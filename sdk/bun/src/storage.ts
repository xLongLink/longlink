import { S3Client } from 'bun';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Settings } from './settings';

/** Keep storage keys relative to the configured Solution prefix. */
function key(name: string) {
    if (name.split('/').some((part) => !part || part === '.' || part === '..' || /[\\%\p{Cc}]/u.test(part))) {
        throw new Error('Invalid storage key');
    }
    return name;
}

function localStorage(root: string) {
    return {
        async read(name: string) {
            return await readFile(path.join(root, key(name)));
        },
        async write(name: string, data: Uint8Array) {
            const file = path.join(root, key(name));
            await mkdir(path.dirname(file), { recursive: true });
            await writeFile(file, data);
        },
        async delete(name: string) {
            await unlink(path.join(root, key(name)));
        }
    };
}

/** Use a local directory in development and scoped S3 requests in production. */
export function storage(config: Settings, root = '.storage') {
    if (config.mode !== 'production') return localStorage(root);
    const { env } = config;
    const prefix = key(env.LONGLINK_STORAGE_PREFIX.replace(/\/$/u, ''));
    const client = new S3Client({
        accessKeyId: env.LONGLINK_STORAGE_USERNAME,
        secretAccessKey: env.LONGLINK_STORAGE_PASSWORD,
        bucket: env.LONGLINK_STORAGE_BUCKET,
        region: env.LONGLINK_STORAGE_REGION,
        endpoint: env.LONGLINK_STORAGE_ENDPOINT_URL
    });

    async function request(method: 'GET' | 'PUT' | 'DELETE', name: string, body?: Uint8Array) {
        const url = client.presign(`${prefix}/${key(name)}`, { method, expiresIn: 60 });
        const response = await fetch(url, {
            method,
            ...(body && { body: Uint8Array.from(body) }),
            redirect: 'error',
            tls: { ca: env.LONGLINK_STORAGE_CERTIFICATE }
        });
        if (response.status === 404 && method === 'GET')
            throw Object.assign(new Error('File not found'), { code: 'ENOENT' });
        if (!response.ok) throw new Error(`Storage ${method} failed (${response.status})`);
        return await response.bytes();
    }

    return {
        async read(name: string) {
            return await request('GET', name);
        },
        async write(name: string, data: Uint8Array) {
            await request('PUT', name, data);
        },
        async delete(name: string) {
            await request('DELETE', name);
        }
    };
}

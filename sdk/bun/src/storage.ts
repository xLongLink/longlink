import { S3Client } from "bun";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Settings } from "./settings";

/** Keep storage keys relative to the configured Solution prefix. */
function key(path: string) {
    if (
        path
            .split("/")
            .some(
                (part) =>
                    !part ||
                    part === "." ||
                    part === ".." ||
                    /[\\%\p{Cc}]/u.test(part),
            )
    ) {
        throw new Error("Invalid storage key");
    }
    return path;
}

/** Use a local directory in development and scoped S3 requests in production. */
export function storage(config: Settings, root = ".storage") {
    if (config.mode !== "production") {
        return {
            async read(path: string) {
                return await readFile(join(root, key(path)));
            },
            async write(path: string, data: Uint8Array) {
                const file = join(root, key(path));
                await mkdir(dirname(file), { recursive: true });
                await writeFile(file, data);
            },
            async delete(path: string) {
                await unlink(join(root, key(path)));
            },
        };
    }

    const { env } = config;
    const prefix = key(env.LONGLINK_STORAGE_PREFIX.replace(/\/$/, ""));
    const client = new S3Client({
        accessKeyId: env.LONGLINK_STORAGE_USERNAME,
        secretAccessKey: env.LONGLINK_STORAGE_PASSWORD,
        bucket: env.LONGLINK_STORAGE_BUCKET,
        region: env.LONGLINK_STORAGE_REGION,
        endpoint: env.LONGLINK_STORAGE_ENDPOINT_URL,
    });

    async function request(
        method: "GET" | "PUT" | "DELETE",
        path: string,
        body?: Uint8Array,
    ) {
        const url = client.presign(`${prefix}/${key(path)}`, {
            method,
            expiresIn: 60,
        });
        const response = await fetch(url, {
            method,
            ...(body && { body: Uint8Array.from(body) }),
            redirect: "error",
            tls: { ca: env.LONGLINK_STORAGE_CERTIFICATE },
        });
        if (response.status === 404 && method === "GET")
            throw Object.assign(new Error("File not found"), {
                code: "ENOENT",
            });
        if (!response.ok)
            throw new Error(`Storage ${method} failed (${response.status})`);
        return await response.bytes();
    }

    return {
        async read(path: string) {
            return await request("GET", path);
        },
        async write(path: string, data: Uint8Array) {
            await request("PUT", path, data);
        },
        async delete(path: string) {
            await request("DELETE", path);
        },
    };
}

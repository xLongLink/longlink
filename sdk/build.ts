import { $ } from 'bun';
import { cp } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import path from 'node:path';
import { t } from 'elysia';
import { Value } from '@sinclair/typebox/value';
import { permissions, environments } from './src/metadata';

const dockerfile = path.resolve(import.meta.dir, 'docker/Dockerfile');
const settings = t.Object({ banner: t.Optional(t.String({ maxLength: 2048 })) });
const project = t.Object({
    version: t.String({ minLength: 1 }),
    description: t.Optional(t.String({ maxLength: 255 })),
    longlink: t.Optional(settings)
});

function validateImage(image: string) {
    const separator = image.lastIndexOf(':');
    const name = image.slice(0, separator);
    const tag = image.slice(separator + 1);
    if (image.length > 255 || separator < 1 || !/^\w[\w.-]{0,127}$/u.test(tag))
        throw new Error('Expected an image with a Docker tag');
    const parts = name.split('/');
    if (parts.length > 1 && parts[0].includes(':')) {
        const host = parts.shift();
        if (host === undefined || !/^[a-z0-9][a-z0-9.-]*:\d{1,5}$/u.test(host)) throw new Error('Invalid registry');
    }
    if (!parts.every((part) => /^[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*$/u.test(part)))
        throw new Error('Invalid image name');
}

function bannerLabel(banner: string) {
    const url = new URL(banner);
    if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || /\s/u.test(banner))
        throw new Error('Expected an HTTPS banner without credentials');
    return `dev.longlink.banner=${banner}`;
}

async function labels(version?: string) {
    const template = path.resolve(import.meta.dir, 'template');
    const data: unknown = await Bun.file(process.cwd() === template ? '../package.json' : 'package.json').json();
    if (!Value.Check(project, data)) throw new Error('Invalid Solution package metadata');
    const release = version ?? data.version;
    if (!Bun.semver.satisfies(release, release)) throw new Error('Invalid Solution version');
    const result = ['--label', `org.opencontainers.image.version=${release}`];
    if (data.description !== undefined)
        result.push('--label', `org.opencontainers.image.description=${data.description}`);
    const banner = data.longlink?.banner;
    if (banner !== undefined) result.push('--label', bannerLabel(banner));
    return result;
}

async function metadata() {
    const catalog = await $`LONGLINK_ENV=development bun --no-env-file dist/solution.js permissions`.text();
    const fields = await $`bun --no-env-file dist/solution.js environments`.text();
    if (!Value.Check(environments, JSON.parse(fields))) throw new Error('Invalid environment declarations');
    if (!Value.Check(permissions, JSON.parse(catalog))) throw new Error('Invalid permissions');
    return [
        '--label',
        `dev.longlink.permissions=${catalog.trim()}`,
        '--label',
        `dev.longlink.environments=${fields.trim()}`
    ];
}

export async function build() {
    const { values } = parseArgs({
        args: Bun.argv.slice(2),
        options: {
            image: { type: 'string' },
            version: { type: 'string' },
            'compile-only': { type: 'boolean', default: false }
        }
    });
    const image = values.image ?? 'longlink-solution:local';
    validateImage(image);
    if (values['compile-only'] && (values.image !== undefined || values.version !== undefined))
        throw new Error('Compile-only does not accept image options');
    await cp(path.resolve(import.meta.dir, 'dist/web'), 'dist/web', { recursive: true });
    if (values['compile-only']) {
        await $`bun build main.ts --compile --external 'drizzle-orm/pglite*' --no-compile-autoload-dotenv --no-compile-autoload-bunfig --outfile dist/solution`;
        return;
    }
    await buildImage(image, values.version);
}

async function buildImage(image: string, version?: string) {
    if (process.platform !== 'linux' || process.arch !== 'x64') throw new Error('Build images on Linux x64');
    await $`bun build main.ts --target=bun --minify --external 'drizzle-orm/pglite*' --outfile dist/solution.js`;
    const options = [...(await labels(version)), ...(await metadata())];
    await $`docker build --file ${dockerfile} --platform linux/amd64 ${options} --tag ${image} .`;
}

if (import.meta.main) await build();

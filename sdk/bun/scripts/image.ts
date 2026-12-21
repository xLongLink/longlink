import { $ } from 'bun';

if (process.platform !== 'linux' || process.arch !== 'x64') throw new Error('Build the image on Linux x64');
const metadata: unknown = await Bun.file(new URL('../package.json', import.meta.url)).json();
if (
    metadata === null ||
    typeof metadata !== 'object' ||
    !('version' in metadata) ||
    typeof metadata.version !== 'string'
) {
    throw new Error('Missing package version');
}
const { version } = metadata;
await $`bun run frontend`;
await $`bun run build`;
const catalog = await $`LONGLINK_ENV=development dist/solution permissions`.text();
const tag = Bun.argv[2] ?? 'longlink-bun:local';
await $`docker build -f template/Dockerfile --label dev.longlink.permissions=${catalog.trim()} --label org.opencontainers.image.version=${version} -t ${tag} .`;

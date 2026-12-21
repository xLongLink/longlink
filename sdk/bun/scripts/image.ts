import { $ } from 'bun';
import { version } from '../package.json';

if (process.platform !== 'linux' || process.arch !== 'x64') throw new Error('Build the image on Linux x64');
await $`bun run frontend`;
await $`bun run build`;
process.chdir('template');
const catalog = await $`LONGLINK_ENV=development dist/solution permissions`.text();
const environments = await $`dist/solution environments`.text();
const tag = Bun.argv[2] ?? 'longlink-bun:local';
await $`docker build --label dev.longlink.permissions=${catalog.trim()} --label dev.longlink.environments=${environments.trim()} --label org.opencontainers.image.version=${version} -t ${tag} .`;

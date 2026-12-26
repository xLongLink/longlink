import { cp, rm } from 'node:fs/promises';
import { dependencies, devDependencies, version } from '../package.json' with { type: 'json' };

const sample = 'dist/sample';
await rm(sample, { recursive: true, force: true });
for (const file of [
    'AGENTS.md',
    'bunfig.toml',
    'main.ts',
    'tsconfig.json',
    'src',
    'tests',
    'migrations',
    '.env.example'
]) {
    await cp(`template/${file}`, `${sample}/${file}`, { recursive: true });
}
await cp('ci', `${sample}/.github/workflows`, { recursive: true });
await cp('.gitignore', `${sample}/gitignore`);

const project = {
    private: true,
    version,
    type: 'module',
    scripts: {
        dev: 'LONGLINK_ENV=development bun --watch main.ts',
        generate: 'drizzle-kit generate --dialect postgresql --schema ./src/models/index.ts --out ./migrations',
        typecheck: 'tsc --noEmit',
        migrate: 'LONGLINK_ENV=development bun main.ts migrate',
        build: 'bun node_modules/longlink/build.ts'
    },
    dependencies: {
        longlink: version,
        elysia: dependencies.elysia,
        'drizzle-orm': dependencies['drizzle-orm'],
        '@sinclair/typebox': dependencies['@sinclair/typebox']
    },
    devDependencies
};
await Bun.write(`${sample}/package.json`, `${JSON.stringify(project, null, 4)}\n`);

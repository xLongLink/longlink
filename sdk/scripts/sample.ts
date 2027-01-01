import { cp, rm } from 'node:fs/promises';
import { dependencies, devDependencies, scripts, version } from '../package.json' with { type: 'json' };

const sample = 'dist/sample';
await rm(sample, { recursive: true, force: true });
for (const file of [
    'AGENTS.md',
    'bunfig.toml',
    'main.ts',
    'solution.json',
    'tsconfig.json',
    'src',
    'tests',
    'migrations',
    '.env.example'
]) {
    await cp(`template/${file}`, `${sample}/${file}`, { recursive: true });
}
await cp('ci/solution.yml', `${sample}/.github/workflows/solution.yml`);
await cp('ci/gitlab.yml', `${sample}/.gitlab-ci.yml`);
await cp('.gitignore', `${sample}/gitignore`);

function templateCommand(command: string) {
    const prefix = 'cd template && ';
    if (!command.startsWith(prefix)) throw new Error(`Expected a template command: ${command}`);
    return command.slice(prefix.length);
}

const project = {
    private: true,
    version,
    type: 'module',
    scripts: {
        dev: templateCommand(scripts.dev),
        generate: templateCommand(scripts.generate),
        typecheck: scripts.typecheck,
        migrate: templateCommand(scripts.migrate),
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

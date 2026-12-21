#!/usr/bin/env bun
import { cp, mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { $ } from 'bun';
import { build, push } from './image';
import { deploy } from './deploy';
import { dependencies, devDependencies, version } from '../package.json' with { type: 'json' };

const [command, ...args] = Bun.argv.slice(2);
const root = path.resolve(import.meta.dir, '..');
const usage = `Usage: longlink init [directory] [--ci github]
       longlink dev | migrate
       longlink build [--image repository:tag] [--version version] | --compile-only
       longlink push --image registry/repository:tag [--latest]
       longlink deploy --email email [--platform origin] [--dry-run] [--env KEY]...
           (--solution id | --organization id --name name --image reference)
Read the deployment password from standard input.`;

async function destination() {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { ci: { type: 'string' } } });
    if (positionals.length > 1 || (values.ci !== undefined && values.ci !== 'github')) throw new Error(usage);
    const target = positionals[0] ?? '.';
    await mkdir(target, { recursive: true });
    const entries = await readdir(target);
    if (entries.length > 0) throw new Error('Choose an empty directory');
    return { target, ci: values.ci };
}

async function init() {
    const { target, ci } = await destination();
    const project = {
        private: true,
        version: '0.1.0',
        type: 'module',
        scripts: {
            dev: 'longlink dev',
            generate: 'drizzle-kit generate',
            typecheck: 'tsc --noEmit',
            migrate: 'longlink migrate',
            build: 'longlink build',
            push: 'longlink push',
            deploy: 'longlink deploy'
        },
        dependencies: {
            longlink: version,
            elysia: dependencies.elysia,
            'drizzle-orm': dependencies['drizzle-orm'],
            '@sinclair/typebox': dependencies['@sinclair/typebox']
        },
        devDependencies
    };
    await cp(path.join(root, 'template'), target, {
        recursive: true,
        force: false,
        filter(file) {
            const name = path.basename(file);
            if (name.startsWith('.env')) return name === '.env.example';
            return !['dist', '.database', '.storage', 'node_modules'].includes(name);
        }
    });
    await writeFile(path.join(target, 'package.json'), `${JSON.stringify(project, null, 4)}\n`, { flag: 'wx' });
    if (ci === 'github') await cp(path.join(root, 'ci'), path.join(target, '.github/workflows'), { recursive: true });
    await writeFile(
        path.join(target, '.gitignore'),
        'node_modules/\ndist/\n.database/\n.storage/\n.env*\n!.env.example\n',
        { flag: 'wx' }
    );
    process.stdout.write(`Created ${path.resolve(target)}. Run bun install and bun run dev there.\n`);
}

async function run() {
    if (!command || command === '--help' || args.includes('--help')) {
        process.stdout.write(`${usage}\n`);
        return;
    }
    if (command === 'init') await init();
    else if (command === 'deploy') await deploy(args);
    else if (command === 'push') await push(args);
    else await projectCommand();
}

async function projectCommand() {
    if (!['dev', 'build', 'migrate'].includes(command) || (command !== 'build' && args.length > 0))
        throw new Error(usage);
    const entry = (await Bun.file('main.ts').exists()) ? 'main.ts' : 'template/main.ts';
    if (!(await Bun.file(entry).exists())) throw new Error('Run this command in a LongLink Solution');
    if (command !== 'migrate' && root !== process.cwd()) {
        await cp(path.join(root, 'dist/web'), 'dist/web', { recursive: true });
    }
    if (command === 'dev') {
        await $`LONGLINK_ENV=development bun --watch ${entry}`;
    } else if (command === 'migrate') {
        await $`LONGLINK_ENV=development bun ${entry} migrate`;
    } else {
        await build(entry, args);
    }
}

try {
    await run();
} catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : 'Command failed'}\n`);
    process.exitCode = 1;
}

#!/usr/bin/env bun
import { cp, mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { $ } from 'bun';
import { dependencies, devDependencies, scripts, version } from '../package.json' with { type: 'json' };

const [command, directory, ...extra] = Bun.argv.slice(2);
const root = path.resolve(import.meta.dir, '..');
const usage = 'Usage: longlink init [directory] | dev | migrate | build';

if (extra.length > 0 || (directory !== undefined && command !== 'init')) {
    process.stderr.write(`${usage}\n`);
    process.exitCode = 1;
} else if (command === 'init') {
    const target = directory ?? '.';
    await mkdir(target, { recursive: true });
    const entries = await readdir(target);
    if (entries.length > 0) throw new Error('Choose an empty directory');
    const project = {
        private: true,
        version: '0.1.0',
        type: 'module',
        scripts: {
            dev: 'longlink dev',
            generate: scripts.generate,
            migrate: 'longlink migrate',
            build: 'longlink build'
        },
        dependencies: { longlink: version, elysia: dependencies.elysia, 'drizzle-orm': dependencies['drizzle-orm'] },
        devDependencies: { 'drizzle-kit': devDependencies['drizzle-kit'] }
    };
    await cp(path.join(root, 'template'), path.join(target, 'template'), {
        recursive: true,
        force: false,
        errorOnExist: true
    });
    await writeFile(path.join(target, 'package.json'), `${JSON.stringify(project, null, 4)}\n`, { flag: 'wx' });
    await writeFile(path.join(target, '.gitignore'), 'node_modules/\ndist/\n.database/\n.storage/\n.env\n', {
        flag: 'wx'
    });
    process.stdout.write(`Created ${path.resolve(target)}. Run bun install and bun run dev there.\n`);
} else if (command === 'dev' || command === 'build' || command === 'migrate') {
    if (!(await Bun.file('template/main.ts').exists())) throw new Error('Run this command in a LongLink Solution');
    if (command !== 'migrate' && root !== process.cwd()) {
        await cp(path.join(root, 'dist/web'), 'dist/web', { recursive: true });
    }
    if (command === 'dev') {
        await $`LONGLINK_ENV=development bun --watch template/main.ts`;
    } else if (command === 'migrate') {
        await $`LONGLINK_ENV=development bun template/main.ts migrate`;
    } else {
        await $`bun build template/main.ts --compile --external 'drizzle-orm/pglite*' --no-compile-autoload-dotenv --no-compile-autoload-bunfig --outfile dist/solution`;
    }
} else {
    process.stdout.write(`${usage}\n`);
    if (command && command !== '--help') process.exitCode = 1;
}

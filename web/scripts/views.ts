import assets from './assets';
import { rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const directory = Bun.argv[2] ?? 'build/views';
const define = {
    'process.env.NODE_ENV': '"production"',
    'import.meta.env.PROD': 'true',
    'import.meta.env.DEV': 'false'
};
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const shimUrl = new URL(import.meta.resolve('es-module-shims'));
const [runtime, bootstrap, shim, styles] = await Promise.all([
    Bun.build({
        entrypoints: ['src/views/runtime.tsx'],
        naming: { entry: 'entry.js' },
        splitting: true,
        minify: true,
        define,
        plugins: [assets],
        loader: { '.css': 'empty' }
    }),
    Bun.build({ entrypoints: ['src/views/bootstrap.ts'], format: 'iife', minify: true, define }),
    Bun.file(shimUrl).text(),
    Bun.$`bun --bun tailwindcss -i src/theme.css --minify`.text()
]);
const script = `${await bootstrap.outputs[0].text()}\n${shim}`;
const modules: Record<string, string> = {};
const files = [];
for (const output of runtime.outputs.toSorted((left, right) => left.path.localeCompare(right.path))) {
    if (!output.path.endsWith('.js')) throw new Error(`Unexpected runtime asset: ${output.path}`);
    const name = output.path.slice(2);
    modules[name] = hash(await output.text());
    files.push({ name, output });
}
const version = hash(`${script}\n${styles}\n${JSON.stringify(modules)}`);
if (!Bun.argv[2]) await rm(directory, { recursive: true, force: true });
await Promise.all([
    ...files.map(async ({ name, output }) => await Bun.write(`${directory}/${name}`, output)),
    Bun.write(`${directory}/runtime.js`, script),
    Bun.write(`${directory}/runtime.css`, styles),
    Bun.write(`${directory}/runtime.json`, JSON.stringify({ version, modules }))
]);

import assets from './assets';

export async function buildViews(directory: string) {
    const [runtime, bootstrap, shim, styles] = await Promise.all([
        Bun.build({
            entrypoints: ['src/views/runtime.tsx'],
            naming: { entry: 'entry.js' },
            splitting: true,
            minify: true,
            define: { 'process.env.NODE_ENV': '"production"' },
            plugins: [assets],
            loader: { '.css': 'empty' }
        }),
        Bun.build({ entrypoints: ['src/views/bootstrap.ts'], format: 'iife', minify: true }),
        Bun.file(await Bun.resolve('es-module-shims', import.meta.dir)).text(),
        Bun.$`bun --bun tailwindcss -i src/theme.css --minify`.text()
    ]);
    const script = `${await bootstrap.outputs[0].text()}\n${shim}`;
    const modules: Record<string, string> = {};
    const outputs = runtime.outputs.toSorted((left, right) => left.path.localeCompare(right.path));
    for (const output of outputs) {
        if (!output.path.endsWith('.js')) throw new Error(`Unexpected runtime asset: ${output.path}`);
        modules[output.path.slice(2)] = Bun.SHA256.hash(await output.text(), 'hex');
    }
    const version = Bun.SHA256.hash(`${script}\n${styles}\n${JSON.stringify(modules)}`, 'hex');
    await Promise.all([
        ...outputs.map(async (output) => await Bun.write(`${directory}/${output.path.slice(2)}`, output)),
        Bun.write(`${directory}/runtime.js`, script),
        Bun.write(`${directory}/runtime.css`, styles),
        Bun.write(`${directory}/runtime.json`, JSON.stringify({ version, modules }))
    ]);
}

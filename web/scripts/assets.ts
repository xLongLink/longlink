import type { BunPlugin } from 'bun';

export default {
    name: 'assets',
    setup(build) {
        build.onLoad({ filter: /\/(?:maplibre-gl-worker|pdf\.worker\.min)\.mjs$/u }, async ({ path }) => {
            const bytes = await Bun.file(path).bytes();
            return { contents: `export default "data:text/javascript;base64,${bytes.toBase64()}"`, loader: 'js' };
        });
        build.onResolve({ filter: /\?(?:raw|inline)$/u }, async ({ path, resolveDir }) => {
            const [file, namespace] = path.split('?');
            return { path: await Bun.resolve(file, resolveDir), namespace };
        });
        build.onLoad({ filter: /.*/u, namespace: 'raw' }, async ({ path }) => ({
            contents: await Bun.file(path).text(),
            loader: 'text'
        }));
        build.onLoad({ filter: /.*/u, namespace: 'inline' }, async ({ path }) => ({
            contents: await Bun.file(path).bytes(),
            loader: 'dataurl'
        }));
    }
} satisfies BunPlugin;

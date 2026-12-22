import type { BunPlugin } from 'bun';

export default {
    name: 'assets',
    setup(build) {
        build.onLoad({ filter: /\/(?:maplibre-gl-worker|pdf\.worker\.min)\.mjs$/u }, async ({ path }) => {
            const bytes = await Bun.file(path).bytes();
            return { contents: `export default "data:text/javascript;base64,${bytes.toBase64()}"`, loader: 'js' };
        });
        build.onResolve({ filter: /\?(?:raw|inline)$/u }, async ({ path, resolveDir }) => ({
            path: await Bun.resolve(path.split('?')[0], resolveDir),
            namespace: 'asset'
        }));
        build.onLoad({ filter: /.*/u, namespace: 'asset' }, async ({ path }) => ({
            contents: await Bun.file(path).bytes(),
            loader: path.endsWith('.jpg') || path.endsWith('.pdf') ? 'dataurl' : 'text'
        }));
    }
} satisfies BunPlugin;

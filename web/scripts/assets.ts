import type { BunPlugin } from 'bun';

export default {
    name: 'assets',
    setup(build) {
        build.onLoad({ filter: /\/(?:maplibre-gl-worker|pdf\.worker\.min)\.mjs$/ }, async ({ path }) => ({
            contents: `export default "data:text/javascript;base64,${(await Bun.file(path).bytes()).toBase64()}"`,
            loader: 'js'
        }));
        build.onResolve({ filter: /\?(raw|inline)$/ }, ({ path, resolveDir }) => ({
            path: Bun.resolveSync(path.split('?')[0], resolveDir),
            namespace: 'asset'
        }));
        build.onLoad({ filter: /.*/, namespace: 'asset' }, async ({ path }) => ({
            contents: await Bun.file(path).bytes(),
            loader: path.endsWith('.jpg') ? 'dataurl' : 'text'
        }));
    }
} satisfies BunPlugin;

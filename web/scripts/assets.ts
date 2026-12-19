import type { BunPlugin } from 'bun';

export default {
    name: 'assets',
    setup(build) {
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

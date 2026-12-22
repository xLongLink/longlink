import type { BunPlugin } from 'bun';

export default {
    name: 'assets',
    setup(build) {
        build.onLoad({ filter: /\/(?:maplibre-gl-worker|pdf\.worker\.min)\.mjs$/u }, inline);
        build.onResolve({ filter: /\?inline$/u }, async ({ path, resolveDir }) => ({
            path: await Bun.resolve(path.split('?')[0], resolveDir),
            namespace: 'inline'
        }));
        build.onLoad({ filter: /.*/u, namespace: 'inline' }, inline);
    }
} satisfies BunPlugin;

async function inline({ path }: { path: string }) {
    return { contents: await Bun.file(path).bytes(), loader: 'dataurl' as const };
}

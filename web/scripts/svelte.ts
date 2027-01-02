import { compile } from 'svelte/compiler';

export default {
    name: 'svelte',
    setup(build) {
        build.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
            const source = await Bun.file(path).text();
            const { js } = compile(source, { filename: path, customElement: /[/\\]src[/\\]ui[/\\]/.test(path) });
            return { contents: js.code, loader: 'js' };
        });
    }
} satisfies Bun.BunPlugin;

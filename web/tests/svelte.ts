import svelte from '@web/scripts/svelte';
import { plugin } from 'bun';
plugin(svelte);
plugin({
    name: 'svelte-client',
    setup(build) {
        build.onResolve({ filter: /^svelte(\/internal\/init-operations|\/reactivity)?$/ }, ({ path }) => ({
            path: require
                .resolve(path)
                .replace('index-server.js', 'index-client.js')
                .replace('/server/init-operations.js', '/init-operations.js')
        }));
    }
});

import { plugin } from 'bun';

plugin({
    name: 'OpenAPI TypeScript compiler API',
    setup(build) {
        build.onResolve({ filter: /^typescript$/ }, () => ({ path: require.resolve('typescript6') }));
    }
});

const { createClient } = await import('@hey-api/openapi-ts');

await createClient({
    input: '../api/openapi/v1.json',
    output: { indexFile: false, path: 'src/lib/generated/platform-api-v1' },
    plugins: [{ name: 'zod', compatibilityVersion: 4, requests: false, responses: false }]
});

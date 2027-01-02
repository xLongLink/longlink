import { runtimeAssets, workbench, workers } from '@web/scripts/editor/workbench/targets';

export default {
    entry: [
        'server.ts!',
        'src/client.ts!',
        'src/site/main.ts!',
        ...[workbench, ...workers].map((entry) => `src/${entry}.ts!`),
        'tests/**/*.ts',
        'scripts/**/*.ts'
    ],
    project: ['src/**/*.{js,ts}!', 'server.ts!'],
    ignoreDependencies: Object.keys(runtimeAssets)
};

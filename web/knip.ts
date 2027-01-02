import { runtimeAssets, workbench, workers } from '@web/scripts/editor/workbench/targets';

export default {
    entry: [
        'server.ts!',
        'src/main.ts!',
        ...[workbench, ...workers].map((entry) => `src/${entry}.ts!`),
        'tests/**/*.ts',
        'scripts/**/*.ts'
    ],
    project: ['src/**/*.{js,svelte,ts}!', 'server.ts!'],
    ignoreDependencies: Object.keys(runtimeAssets)
};

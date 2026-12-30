/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import path from 'node:path';

import { buildWebview, bundleScripts } from '../../build/extensions/webview.mts';

const root = import.meta.dirname;
const src = path.join(root, 'mermaid-src');
const icons = path.join(path.dirname(require.resolve('@vscode/codicons/package.json')), 'dist', 'codicon.css');
const loader = { '.ttf': 'dataurl', '.woff': 'dataurl', '.woff2': 'dataurl' } as const;

// Notebook renderers can only load chunks from the folder of their entry module.
const files = {
    [path.join(src, 'markdown-preview.js')]: `import './markdown/index.ts';`,
    [path.join(src, 'notebook.js')]: `export { activate } from './notebook/index.ts';`,
    [path.join(src, 'markdown-editor.js')]: `import './markdownEditor/index.ts';`,
    [path.join(src, 'diagram-editor.js')]: `import './chat/index-editor.ts';`
};

await buildWebview(root, 'mermaid-src', 'webview-out', [...Object.keys(files), icons], {
    files,
    loader,
    splitting: true,
    plugins: [
        {
            name: 'diagram-styles',
            setup(build) {
                build.onLoad({ filter: /diagramStyles\.css$/ }, async (args) => {
                    const [css] = await bundleScripts([args.path], { loader });
                    return { contents: await css.text(), loader: 'text' };
                });
            }
        }
    ]
});

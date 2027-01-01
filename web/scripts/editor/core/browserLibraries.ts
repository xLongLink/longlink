/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'node:path';

import { build, write } from 'bun';

// Unbundled workbench windows and workers resolve relative ESM imports only.
const browserLibraries = [
    'vs/base/browser/dompurify/dompurify',
    'ui/base/lit',
    'ui/base/floating',
    'vs/base/common/yaml-parser',
    'vs/base/common/marked/marked',
    'vs/base/common/semver/semver',
    'vs/base/common/jsonc-parser',
    'vs/base/common/webLanguages',
    'vs/base/common/zod'
];

export async function buildBrowserLibraries() {
    await Promise.all([
        buildMonacoCore(),
        ...browserLibraries.map(async (entry) => {
            const base = path.join(import.meta.dirname, '../../../src', entry);
            const { outputs } = await build({ entrypoints: [`${base}.d.ts`], target: 'browser' });
            await write(`${base}.js`, outputs[0]);
        })
    ]);
}

async function buildMonacoCore() {
    const entry = path.join(import.meta.dirname, 'monacoCore.js');
    const { outputs } = await build({ entrypoints: [entry], target: 'browser' });
    await write(path.join(import.meta.dirname, '../../../src/vs/base/common/monacoCore.js'), outputs[0]);
}

if (import.meta.main) await buildBrowserLibraries();

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'node:path';

import { build, write } from 'bun';

// Unbundled workbench windows and workers resolve relative ESM imports only.
const browserLibraries = [
    'browser/dompurify/dompurify',
    'browser/lit',
    'common/yaml-parser',
    'common/marked/marked',
    'common/semver/semver',
    'common/jsonc-parser',
    'common/webLanguages'
];

export async function buildBrowserLibraries() {
    await Promise.all(
        browserLibraries.map(async (entry) => {
            const base = path.join(import.meta.dirname, '../../../src/vs/base', entry);
            const { outputs } = await build({ entrypoints: [`${base}.d.ts`], target: 'browser' });
            await write(`${base}.js`, outputs[0]);
        })
    );
}

if (import.meta.main) await buildBrowserLibraries();

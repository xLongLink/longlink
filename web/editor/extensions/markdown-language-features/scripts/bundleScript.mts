/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'node:path';

export async function bundleScript(contents: string, format: 'esm' | 'iife' = 'esm'): Promise<string> {
    const entry = path.join(import.meta.dirname, '..', 'test.ts');
    const result = await Bun.build({
        entrypoints: [entry],
        files: { [entry]: contents },
        target: 'browser',
        format,
        loader: { '.css': 'text' }
    });
    return result.outputs[0].text();
}

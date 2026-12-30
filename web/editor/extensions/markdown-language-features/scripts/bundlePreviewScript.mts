/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'node:path';

import { bundleScripts } from '../../../build/extensions/webview.mts';

export async function bundlePreviewScript(entry: string): Promise<string> {
    const [script] = await bundleScripts([path.join(import.meta.dirname, '..', 'preview-src', entry)], {
        format: 'iife'
    });
    return script.text();
}

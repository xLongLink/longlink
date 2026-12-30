/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { buildWebview } from '../../build/extensions/webview.mts';

await Promise.all([
    buildWebview(import.meta.dirname, 'notebook-src', 'notebook-out', ['cellAttachmentRenderer.ts']),
    buildWebview(import.meta.dirname, 'notebook-src/renderer', 'renderer-out', ['index.ts'])
]);

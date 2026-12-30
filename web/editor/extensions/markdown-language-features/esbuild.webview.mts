/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { buildWebview } from '../../build/extensions/webview.mts';

await buildWebview(import.meta.dirname, 'preview-src', 'media', ['index.ts', 'pre.ts'], { format: 'iife' });

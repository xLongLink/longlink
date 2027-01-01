/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';

import { IWebviewService } from '@/vs/workbench/contrib/webview/browser/webview.js';
import { WebviewService } from '@/vs/workbench/contrib/webview/browser/webviewService.js';

registerSingleton(IWebviewService, WebviewService, InstantiationType.Delayed);

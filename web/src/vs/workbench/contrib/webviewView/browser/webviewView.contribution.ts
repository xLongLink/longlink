/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';

import { IWebviewViewService, WebviewViewService } from '@/vs/workbench/contrib/webviewView/browser/webviewViewService.js';

registerSingleton(IWebviewViewService, WebviewViewService, InstantiationType.Delayed);

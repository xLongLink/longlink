/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { IProductConfiguration } from '@vswork/core/common/product.js';

declare const VSWORK_BUILD: { commit?: string; date: string };

const licenseUrl = 'https://github.com/xLongLink/longlink/blob/main/LICENSE';
const product: IProductConfiguration = {
    ...(typeof VSWORK_BUILD === 'undefined' ? {} : VSWORK_BUILD),
    version: '1.151.1',
    nameShort: 'VSWork',
    nameLong: 'VSWork',
    applicationName: 'work',
    dataFolderName: '.vswork',
    sharedDataFolderName: '.vswork-shared',
    urlProtocol: 'vswork',
    licenseUrl,
    serverLicense: [],
    serverLicenseUrl: licenseUrl,
    reportIssueUrl: 'https://github.com/xLongLink/longlink/issues/new',
    extensionProperties: {},
    builtInExtensionsEnabledWithAutoUpdates: [],
    webviewContentExternalBaseUrlTemplate: 'https://{{uuid}}.vscode-cdn.net/insider/ef65ac1ba57f57f2a3961bfe94aa20481caca4c6/out/vs/workbench/contrib/webview/browser/pre/'
};

export default product;

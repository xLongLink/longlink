/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FileAccess, Schemas } from '@/vs/base/common/network.js';
import { URI } from '@/vs/base/common/uri.js';

import { IFileService } from '@/vs/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';
import { ILogService } from '@/vs/platform/log/common/log.js';
import { IExtensionResourceLoaderService } from '@/vs/platform/extensionResourceLoader/common/extensionResourceLoader.js';

class ExtensionResourceLoaderService implements IExtensionResourceLoaderService {
    declare readonly _serviceBrand: undefined;

    constructor(
        @IFileService private readonly fileService: IFileService,
        @ILogService private readonly logService: ILogService
    ) {}

    async readExtensionResource(uri: URI): Promise<string> {
        uri = FileAccess.uriToBrowserUri(uri);

        if (uri.scheme !== Schemas.http && uri.scheme !== Schemas.https && uri.scheme !== Schemas.data) {
            const result = await this.fileService.readFile(uri);
            return result.value.toString();
        }

        const response = await fetch(uri.toString(true));
        if (response.status !== 200) {
            this.logService.info(`Request to '${uri.toString(true)}' failed with status code ${response.status}`);
            throw new Error(response.statusText);
        }
        return response.text();
    }
}

registerSingleton(IExtensionResourceLoaderService, ExtensionResourceLoaderService, InstantiationType.Delayed);

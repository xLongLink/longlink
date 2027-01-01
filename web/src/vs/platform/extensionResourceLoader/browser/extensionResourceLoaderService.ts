/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FileAccess, Schemas } from '@vswork/core/common/network.js';
import { URI } from '@vswork/core/common/uri.js';

import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { IEnvironmentService } from '@/vs/platform/environment/common/environment.js';
import { IExtensionGalleryManifestService } from '@/vs/platform/extensionManagement/common/extensionGalleryManifest.js';
import { IFileService } from '@/vs/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';
import { ILogService } from '@/vs/platform/log/common/log.js';
import { IProductService } from '@/vs/platform/product/common/productService.js';
import { IStorageService } from '@/vs/platform/storage/common/storage.js';
import {
    AbstractExtensionResourceLoaderService,
    IExtensionResourceLoaderService
} from '@/vs/platform/extensionResourceLoader/common/extensionResourceLoader.js';

class ExtensionResourceLoaderService extends AbstractExtensionResourceLoaderService {
    declare readonly _serviceBrand: undefined;

    constructor(
        @IFileService fileService: IFileService,
        @IStorageService storageService: IStorageService,
        @IProductService productService: IProductService,
        @IEnvironmentService environmentService: IEnvironmentService,
        @IConfigurationService configurationService: IConfigurationService,
        @IExtensionGalleryManifestService
        extensionGalleryManifestService: IExtensionGalleryManifestService,
        @ILogService logService: ILogService
    ) {
        super(
            fileService,
            storageService,
            productService,
            environmentService,
            configurationService,
            extensionGalleryManifestService,
            logService
        );
    }

    async readExtensionResource(uri: URI): Promise<string> {
        uri = FileAccess.uriToBrowserUri(uri);

        if (uri.scheme !== Schemas.http && uri.scheme !== Schemas.https && uri.scheme !== Schemas.data) {
            const result = await this._fileService.readFile(uri);
            return result.value.toString();
        }

        const requestInit: RequestInit = {};
        if (await this.isExtensionGalleryResource(uri)) {
            requestInit.headers = await this.getExtensionGalleryRequestHeaders(uri);
            requestInit.mode = 'cors'; /* set mode to cors so that above headers are always passed */
        }

        const response = await fetch(uri.toString(true), requestInit);
        if (response.status !== 200) {
            this._logService.info(`Request to '${uri.toString(true)}' failed with status code ${response.status}`);
            throw new Error(response.statusText);
        }
        return response.text();
    }
}

registerSingleton(IExtensionResourceLoaderService, ExtensionResourceLoaderService, InstantiationType.Delayed);

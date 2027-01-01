/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { URI } from '@vswork/core/common/uri.js';

import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { IEnvironmentService } from '@/vs/platform/environment/common/environment.js';
import { IExtensionGalleryManifestService } from '@/vs/platform/extensionManagement/common/extensionGalleryManifest.js';
import { IFileService } from '@/vs/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';
import { ILogService } from '@/vs/platform/log/common/log.js';
import { IProductService } from '@/vs/platform/product/common/productService.js';
import { asTextOrError, IRequestService } from '@/vs/platform/request/common/request.js';
import { IStorageService } from '@/vs/platform/storage/common/storage.js';
import { AbstractExtensionResourceLoaderService, IExtensionResourceLoaderService } from '@/vs/platform/extensionResourceLoader/common/extensionResourceLoader.js';

export class ExtensionResourceLoaderService extends AbstractExtensionResourceLoaderService {
    constructor(
        @IFileService fileService: IFileService,
        @IStorageService storageService: IStorageService,
        @IProductService productService: IProductService,
        @IEnvironmentService environmentService: IEnvironmentService,
        @IConfigurationService configurationService: IConfigurationService,
        @IExtensionGalleryManifestService
        extensionGalleryManifestService: IExtensionGalleryManifestService,
        @IRequestService private readonly _requestService: IRequestService,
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
        if (await this.isExtensionGalleryResource(uri)) {
            const headers = await this.getExtensionGalleryRequestHeaders(uri);
            const requestContext = await this._requestService.request(
                { url: uri.toString(), headers, callSite: 'extensionResourceLoader.readExtensionResource' },
                CancellationToken.None
            );
            return (await asTextOrError(requestContext)) || '';
        }
        const result = await this._fileService.readFile(uri);
        return result.value.toString();
    }
}

registerSingleton(IExtensionResourceLoaderService, ExtensionResourceLoaderService, InstantiationType.Delayed);

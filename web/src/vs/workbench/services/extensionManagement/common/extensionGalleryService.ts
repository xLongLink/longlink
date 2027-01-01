/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { IEnvironmentService } from '@/vs/platform/environment/common/environment.js';
import { IExtensionGalleryManifestService } from '@/vs/platform/extensionManagement/common/extensionGalleryManifest.js';
import { ExtensionGalleryManifestService } from '@/vs/platform/extensionManagement/common/extensionGalleryManifestService.js';
import { AbstractExtensionGalleryService } from '@/vs/platform/extensionManagement/common/extensionGalleryService.js';
import {
    IAllowedExtensionsService,
    IExtensionGalleryService
} from '@/vs/platform/extensionManagement/common/extensionManagement.js';
import { IFileService } from '@/vs/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';
import { ILogService } from '@/vs/platform/log/common/log.js';
import { IProductService } from '@/vs/platform/product/common/productService.js';
import { IRequestService } from '@/vs/platform/request/common/request.js';
import { IStorageService } from '@/vs/platform/storage/common/storage.js';
import { ITelemetryService } from '@/vs/platform/telemetry/common/telemetry.js';

export class WorkbenchExtensionGalleryService extends AbstractExtensionGalleryService {
    constructor(
        @IStorageService storageService: IStorageService,
        @IRequestService requestService: IRequestService,
        @ILogService logService: ILogService,
        @IEnvironmentService environmentService: IEnvironmentService,
        @ITelemetryService telemetryService: ITelemetryService,
        @IFileService fileService: IFileService,
        @IProductService productService: IProductService,
        @IConfigurationService configurationService: IConfigurationService,
        @IAllowedExtensionsService
        allowedExtensionsService: IAllowedExtensionsService,
        @IExtensionGalleryManifestService
        extensionGalleryManifestService: IExtensionGalleryManifestService
    ) {
        super(
            storageService,
            requestService,
            logService,
            environmentService,
            telemetryService,
            fileService,
            productService,
            configurationService,
            allowedExtensionsService,
            extensionGalleryManifestService
        );
    }
}

registerSingleton(IExtensionGalleryManifestService, ExtensionGalleryManifestService, InstantiationType.Delayed);
registerSingleton(IExtensionGalleryService, WorkbenchExtensionGalleryService, InstantiationType.Delayed);

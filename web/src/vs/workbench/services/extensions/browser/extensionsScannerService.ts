/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IExtensionsProfileScannerService } from '@vswork/platform/extensionManagement/common/extensionsProfileScannerService.js';
import {
    AbstractExtensionsScannerService,
    IExtensionsScannerService,
    Translations
} from '@vswork/platform/extensionManagement/common/extensionsScannerService.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { IUserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfile.js';

import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { IUserDataProfileService } from '@/vs/workbench/services/userDataProfile/common/userDataProfile.js';

export class ExtensionsScannerService extends AbstractExtensionsScannerService implements IExtensionsScannerService {
    constructor(
        @IUserDataProfileService userDataProfileService: IUserDataProfileService,
        @IUserDataProfilesService userDataProfilesService: IUserDataProfilesService,
        @IExtensionsProfileScannerService
        extensionsProfileScannerService: IExtensionsProfileScannerService,
        @IFileService fileService: IFileService,
        @ILogService logService: ILogService,
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService,
        @IProductService productService: IProductService,
        @IUriIdentityService uriIdentityService: IUriIdentityService,
        @IInstantiationService instantiationService: IInstantiationService
    ) {
        super(
            uriIdentityService.extUri.joinPath(environmentService.userRoamingDataHome, 'systemExtensions'),
            uriIdentityService.extUri.joinPath(environmentService.userRoamingDataHome, 'userExtensions'),
            userDataProfileService.currentProfile,
            userDataProfilesService,
            extensionsProfileScannerService,
            fileService,
            logService,
            environmentService,
            productService,
            uriIdentityService,
            instantiationService
        );
    }

    protected getTranslations(): Promise<Translations> {
        return Promise.resolve({});
    }
}

registerSingleton(IExtensionsScannerService, ExtensionsScannerService, InstantiationType.Delayed);

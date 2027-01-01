/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    AbstractExtensionsProfileScannerService,
    IExtensionsProfileScannerService
} from '@/vs/platform/extensionManagement/common/extensionsProfileScannerService.js';
import { IFileService } from '@/vs/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';
import { ILogService } from '@/vs/platform/log/common/log.js';
import { IUriIdentityService } from '@/vs/platform/uriIdentity/common/uriIdentity.js';
import { IUserDataProfilesService } from '@/vs/platform/userDataProfile/common/userDataProfile.js';

import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';

export class ExtensionsProfileScannerService extends AbstractExtensionsProfileScannerService {
    constructor(
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService,
        @IFileService fileService: IFileService,
        @IUserDataProfilesService userDataProfilesService: IUserDataProfilesService,
        @IUriIdentityService uriIdentityService: IUriIdentityService,
        @ILogService logService: ILogService
    ) {
        super(
            environmentService.userRoamingDataHome,
            fileService,
            userDataProfilesService,
            uriIdentityService,
            logService
        );
    }
}

registerSingleton(IExtensionsProfileScannerService, ExtensionsProfileScannerService, InstantiationType.Delayed);

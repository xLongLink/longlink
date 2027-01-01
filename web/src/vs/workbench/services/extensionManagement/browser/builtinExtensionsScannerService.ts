/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mainWindow } from '@/vs/base/browser/window.js';
import { builtinExtensionsPath, FileAccess } from '@/vs/base/common/network.js';
import { isWeb } from '@/vs/base/common/platform.js';
import { getGalleryExtensionId } from '@/vs/platform/extensionManagement/common/extensionManagementUtil.js';
import { ITranslations, localizeManifest } from '@/vs/platform/extensionManagement/common/extensionNls.js';
import {
    ExtensionType,
    IBuiltinExtensionsScannerService,
    IExtension,
    IExtensionManifest,
    TargetPlatform
} from '@/vs/platform/extensions/common/extensions.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';
import { ILogService } from '@/vs/platform/log/common/log.js';
import { IUriIdentityService } from '@/vs/platform/uriIdentity/common/uriIdentity.js';

import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';

interface IBundledExtension {
    extensionPath: string;
    packageJSON: IExtensionManifest;
    packageNLS?: ITranslations;
    readmePath?: string;
    changelogPath?: string;
}

export class BuiltinExtensionsScannerService implements IBuiltinExtensionsScannerService {
    declare readonly _serviceBrand: undefined;

    private readonly builtinExtensionsPromises: Promise<IExtension>[] = [];

    constructor(
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService,
        @IUriIdentityService uriIdentityService: IUriIdentityService,
        @ILogService logService: ILogService
    ) {
        if (isWeb) {
            const builtinExtensionsServiceUrl = FileAccess.asBrowserUri(builtinExtensionsPath);
            if (builtinExtensionsServiceUrl) {
                let bundledExtensions: IBundledExtension[] = [];

                if (environmentService.isBuilt) {
                    // Built time configuration (do NOT modify)
                    bundledExtensions = [/*BUILD->INSERT_BUILTIN_EXTENSIONS*/];
                } else {
                    // Find builtin extensions by checking for DOM
                    const builtinExtensionsElement = mainWindow.document.getElementById(
                        'vscode-workbench-builtin-extensions'
                    );
                    const builtinExtensionsElementAttribute = builtinExtensionsElement
                        ? builtinExtensionsElement.getAttribute('data-settings')
                        : undefined;
                    if (builtinExtensionsElementAttribute) {
                        try {
                            bundledExtensions = JSON.parse(builtinExtensionsElementAttribute) as IBundledExtension[];
                        } catch {
                            /* ignore error*/
                        }
                    }
                }

                this.builtinExtensionsPromises = bundledExtensions.map(async (e) => {
                    const id = getGalleryExtensionId(e.packageJSON.publisher, e.packageJSON.name);
                    return {
                        identifier: { id },
                        location: uriIdentityService.extUri.joinPath(builtinExtensionsServiceUrl, e.extensionPath),
                        type: ExtensionType.System,
                        isBuiltin: true,
                        manifest: e.packageNLS
                            ? localizeManifest(logService, e.packageJSON, e.packageNLS)
                            : e.packageJSON,
                        readmeUrl: e.readmePath
                            ? uriIdentityService.extUri.joinPath(builtinExtensionsServiceUrl, e.readmePath)
                            : undefined,
                        changelogUrl: e.changelogPath
                            ? uriIdentityService.extUri.joinPath(builtinExtensionsServiceUrl, e.changelogPath)
                            : undefined,
                        targetPlatform: TargetPlatform.WEB,
                        validations: [],
                        isValid: true,
                        preRelease: false
                    };
                });
            }
        }
    }

    async scanBuiltinExtensions(): Promise<IExtension[]> {
        return [...(await Promise.all(this.builtinExtensionsPromises))];
    }
}

registerSingleton(IBuiltinExtensionsScannerService, BuiltinExtensionsScannerService, InstantiationType.Delayed);

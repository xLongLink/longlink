/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mainWindow } from '@/vs/base/browser/window.js';
import { builtinExtensionsPath, FileAccess } from '@/vs/base/common/network.js';
import { isWeb, Language } from '@/vs/base/common/platform.js';
import { URI } from '@/vs/base/common/uri.js';
import { getGalleryExtensionId } from '@/vs/platform/extensionManagement/common/extensionManagementUtil.js';
import { ITranslations, localizeManifest } from '@/vs/platform/extensionManagement/common/extensionNls.js';
import { IExtensionResourceLoaderService } from '@/vs/platform/extensionResourceLoader/common/extensionResourceLoader.js';
import {
    ExtensionType,
    IBuiltinExtensionsScannerService,
    IExtension,
    IExtensionManifest,
    TargetPlatform
} from '@/vs/platform/extensions/common/extensions.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';
import { ILogService } from '@/vs/platform/log/common/log.js';
import { IProductService } from '@/vs/platform/product/common/productService.js';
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

    private nlsUrl: URI | undefined;

    constructor(
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService,
        @IUriIdentityService uriIdentityService: IUriIdentityService,
        @IExtensionResourceLoaderService
        private readonly extensionResourceLoaderService: IExtensionResourceLoaderService,
        @IProductService productService: IProductService,
        @ILogService private readonly logService: ILogService
    ) {
        if (isWeb) {
            const nlsBaseUrl = productService.extensionsGallery?.nlsBaseUrl;
            // Only use the nlsBaseUrl if we are using a language other than the default, English.
            if (nlsBaseUrl && productService.commit && !Language.isDefaultVariant()) {
                this.nlsUrl = URI.joinPath(
                    URI.parse(nlsBaseUrl),
                    productService.commit,
                    productService.version,
                    Language.value()
                );
            }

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
                            ? await this.localizeManifest(id, e.packageJSON, e.packageNLS)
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

    private async localizeManifest(
        extensionId: string,
        manifest: IExtensionManifest,
        fallbackTranslations: ITranslations
    ): Promise<IExtensionManifest> {
        if (!this.nlsUrl) {
            return localizeManifest(this.logService, manifest, fallbackTranslations);
        }
        // the `package` endpoint returns the translations in a key-value format similar to the package.nls.json file.
        const uri = URI.joinPath(this.nlsUrl, extensionId, 'package');
        try {
            const res = await this.extensionResourceLoaderService.readExtensionResource(uri);
            const json = JSON.parse(res.toString()) as ITranslations;
            return localizeManifest(this.logService, manifest, json, fallbackTranslations);
        } catch (e) {
            this.logService.error(e as Error);
            return localizeManifest(this.logService, manifest, fallbackTranslations);
        }
    }
}

registerSingleton(IBuiltinExtensionsScannerService, BuiltinExtensionsScannerService, InstantiationType.Delayed);

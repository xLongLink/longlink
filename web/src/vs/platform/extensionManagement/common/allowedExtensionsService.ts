/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '@vswork/core/common/event.js';
import { createCommandUri, IMarkdownString, MarkdownString } from '@vswork/core/common/htmlContent.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { isBoolean, isObject, isUndefined } from '@vswork/core/common/types.js';
import * as nls from '@vswork/core/nls.js';

import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { ExtensionType, IExtension, TargetPlatform } from '@/vs/platform/extensions/common/extensions.js';
import { IProductService } from '@/vs/platform/product/common/productService.js';
import {
    AllowedExtensionsConfigKey,
    AllowedExtensionsConfigValueType,
    IAllowedExtensionsService,
    IGalleryExtension
} from '@/vs/platform/extensionManagement/common/extensionManagement.js';

function isGalleryExtension(extension: unknown): extension is IGalleryExtension {
    return (extension as IGalleryExtension).type === 'gallery';
}

function isIExtension(extension: unknown): extension is IExtension {
    return (
        (extension as IExtension).type === ExtensionType.User || (extension as IExtension).type === ExtensionType.System
    );
}

const VersionRegex = /^(?<version>\d+\.\d+\.\d+(-.*)?)(@(?<platform>.+))?$/;

export class AllowedExtensionsService extends Disposable implements IAllowedExtensionsService {
    _serviceBrand: undefined;

    private readonly publisherOrgs: string[];

    private _allowedExtensionsConfigValue: AllowedExtensionsConfigValueType | undefined;
    get allowedExtensionsConfigValue(): AllowedExtensionsConfigValueType | undefined {
        return this._allowedExtensionsConfigValue;
    }
    private _onDidChangeAllowedExtensions = this._register(new Emitter<void>());
    readonly onDidChangeAllowedExtensionsConfigValue = this._onDidChangeAllowedExtensions.event;

    constructor(
        @IProductService productService: IProductService,
        @IConfigurationService
        protected readonly configurationService: IConfigurationService
    ) {
        super();
        this.publisherOrgs = productService.extensionPublisherOrgs?.map((p) => p.toLowerCase()) ?? [];
        this._allowedExtensionsConfigValue = this.getAllowedExtensionsValue();
        this._register(
            this.configurationService.onDidChangeConfiguration((e) => {
                if (e.affectsConfiguration(AllowedExtensionsConfigKey)) {
                    this._allowedExtensionsConfigValue = this.getAllowedExtensionsValue();
                    this._onDidChangeAllowedExtensions.fire();
                }
            })
        );
    }

    private getAllowedExtensionsValue(): AllowedExtensionsConfigValueType | undefined {
        const value = this.configurationService.getValue<AllowedExtensionsConfigValueType | undefined>(
            AllowedExtensionsConfigKey
        );
        if (!isObject(value) || Array.isArray(value)) {
            return undefined;
        }
        const entries = Object.entries(value).map(([key, value]) => [key.toLowerCase(), value] as const);
        if (entries.length === 1 && entries[0][0] === '*' && entries[0][1] === true) {
            return undefined;
        }
        const allowed = Object.fromEntries(entries);
        Object.setPrototypeOf(allowed, null);
        return allowed;
    }

    isAllowed(
        extension:
            | IGalleryExtension
            | IExtension
            | {
                  id: string;
                  publisherDisplayName: string | undefined;
                  version?: string;
                  prerelease?: boolean;
                  targetPlatform?: TargetPlatform;
              }
    ): true | IMarkdownString {
        if (!this._allowedExtensionsConfigValue) {
            return true;
        }

        let id: string;
        let version: string;
        let targetPlatform: TargetPlatform;
        let prerelease: boolean;
        let publisher: string;
        let publisherDisplayName: string | undefined;

        if (isGalleryExtension(extension)) {
            id = extension.identifier.id.toLowerCase();
            version = extension.version;
            prerelease = extension.properties.isPreReleaseVersion;
            publisher = extension.publisher.toLowerCase();
            publisherDisplayName = extension.publisherDisplayName.toLowerCase();
            targetPlatform = extension.properties.targetPlatform;
        } else if (isIExtension(extension)) {
            id = extension.identifier.id.toLowerCase();
            version = extension.manifest.version;
            prerelease = extension.preRelease;
            publisher = extension.manifest.publisher.toLowerCase();
            publisherDisplayName = extension.publisherDisplayName?.toLowerCase();
            targetPlatform = extension.targetPlatform;
        } else {
            id = extension.id.toLowerCase();
            version = extension.version ?? '*';
            targetPlatform = extension.targetPlatform ?? TargetPlatform.UNIVERSAL;
            prerelease = extension.prerelease ?? false;
            publisher = extension.id.substring(0, extension.id.indexOf('.')).toLowerCase();
            publisherDisplayName = extension.publisherDisplayName?.toLowerCase();
        }

        const settingsCommandLink = createCommandUri('workbench.action.openSettings', {
            query: `@id:${AllowedExtensionsConfigKey}`
        }).toString();
        const extensionValue = this._allowedExtensionsConfigValue[id];
        const extensionReason = new MarkdownString(
            nls.localize('specific extension not allowed', 'it is not in the [allowed list]({0})', settingsCommandLink)
        );
        if (!isUndefined(extensionValue)) {
            if (isBoolean(extensionValue)) {
                return extensionValue ? true : extensionReason;
            }
            if (extensionValue === 'stable' && prerelease) {
                return new MarkdownString(
                    nls.localize(
                        'extension prerelease not allowed',
                        'the pre-release versions of this extension are not in the [allowed list]({0})',
                        settingsCommandLink
                    )
                );
            }
            if (
                version !== '*' &&
                Array.isArray(extensionValue) &&
                !extensionValue.some((v) => {
                    const match = VersionRegex.exec(v);
                    if (match && match.groups) {
                        const { platform: p, version: v } = match.groups;
                        if (v !== version) {
                            return false;
                        }
                        if (targetPlatform !== TargetPlatform.UNIVERSAL && p && targetPlatform !== p) {
                            return false;
                        }
                        return true;
                    }
                    return false;
                })
            ) {
                return new MarkdownString(
                    nls.localize(
                        'specific version of extension not allowed',
                        'the version {0} of this extension is not in the [allowed list]({1})',
                        version,
                        settingsCommandLink
                    )
                );
            }
            return true;
        }

        const publisherKey =
            publisherDisplayName && this.publisherOrgs.includes(publisherDisplayName)
                ? publisherDisplayName
                : publisher;
        const publisherValue = this._allowedExtensionsConfigValue[publisherKey];
        if (!isUndefined(publisherValue)) {
            if (isBoolean(publisherValue)) {
                return publisherValue
                    ? true
                    : new MarkdownString(
                          nls.localize(
                              'publisher not allowed',
                              'the extensions from this publisher are not in the [allowed list]({1})',
                              publisherKey,
                              settingsCommandLink
                          )
                      );
            }
            if (publisherValue === 'stable' && prerelease) {
                return new MarkdownString(
                    nls.localize(
                        'prerelease versions from this publisher not allowed',
                        'the pre-release versions from this publisher are not in the [allowed list]({1})',
                        publisherKey,
                        settingsCommandLink
                    )
                );
            }
            return true;
        }

        if (this._allowedExtensionsConfigValue['*'] === true) {
            return true;
        }

        return extensionReason;
    }
}

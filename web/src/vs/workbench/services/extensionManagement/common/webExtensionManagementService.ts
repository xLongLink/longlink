/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@vswork/core/common/event.js';
import { MarkdownString } from '@vswork/core/common/htmlContent.js';
import { localize } from '@vswork/core/nls.js';
import { ILocalExtension } from '@vswork/platform/extensionManagement/common/extensionManagement.js';
import {
    ExtensionType,
    IBuiltinExtensionsScannerService,
    TargetPlatform
} from '@vswork/platform/extensions/common/extensions.js';

import { IProfileAwareExtensionManagementService } from '@/vs/workbench/services/extensionManagement/common/extensionManagement.js';

const readOnly = localize('builtinOnly', 'Only built-in features are available.');

function unsupported(): Promise<never> {
    return Promise.reject(new Error(readOnly));
}

export class WebExtensionManagementService implements IProfileAwareExtensionManagementService {
    declare readonly _serviceBrand: undefined;
    readonly preferPreReleases = false;
    readonly onInstallExtension = Event.None;
    readonly onDidInstallExtensions = Event.None;
    readonly onUninstallExtension = Event.None;
    readonly onDidUninstallExtension = Event.None;
    readonly onDidUpdateExtensionMetadata = Event.None;
    readonly onProfileAwareDidInstallExtensions = Event.None;
    readonly onProfileAwareDidUninstallExtension = Event.None;
    readonly onProfileAwareDidUpdateExtensionMetadata = Event.None;
    readonly onDidChangeProfile = Event.None;

    constructor(@IBuiltinExtensionsScannerService private readonly scanner: IBuiltinExtensionsScannerService) {}

    async getInstalled(type?: ExtensionType): Promise<ILocalExtension[]> {
        if (type === ExtensionType.User) {
            return [];
        }
        const extensions = await this.scanner.scanBuiltinExtensions();
        return extensions.map((extension) => ({
            ...extension,
            isMachineScoped: false,
            isApplicationScoped: false,
            publisherId: null,
            publisherDisplayName: undefined,
            isPreReleaseVersion: false,
            hasPreReleaseVersion: false,
            targetPlatform: TargetPlatform.WEB,
            updated: false,
            pinned: false,
            forceAutoUpdate: false,
            private: false,
            isWorkspaceScoped: false,
            source: 'resource',
            size: 0
        }));
    }

    getTargetPlatform() {
        return Promise.resolve(TargetPlatform.WEB);
    }
    getExtensionsControlManifest() {
        return Promise.resolve({ malicious: [], deprecated: {}, search: [] });
    }
    canInstall() {
        return Promise.resolve(new MarkdownString(readOnly));
    }
    async cleanUp() {}
    async copyExtensions() {}
    async resetPinnedStateForAllUserExtensions() {}
    registerParticipant() {}

    readonly zip = unsupported;
    readonly getManifest = unsupported;
    readonly install = unsupported;
    readonly installFromGallery = unsupported;
    readonly installGalleryExtensions = unsupported;
    readonly installFromLocation = unsupported;
    readonly installExtensionsFromProfile = unsupported;
    readonly uninstall = unsupported;
    readonly uninstallExtensions = unsupported;
    readonly toggleApplicationScope = unsupported;
    readonly updateMetadata = unsupported;
    readonly download = unsupported;
}

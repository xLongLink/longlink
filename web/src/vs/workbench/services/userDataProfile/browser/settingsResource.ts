/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '@/vs/base/common/uri.js';
import { VSBuffer } from '@/vs/base/common/buffer.js';
import { localize } from '@/vs/nls.js';
import {
    ConfigurationScope,
    Extensions,
    IConfigurationRegistry
} from '@/vs/platform/configuration/common/configurationRegistry.js';
import { FileOperationError, FileOperationResult, IFileService } from '@/vs/platform/files/common/files.js';
import { IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';
import { ILogService } from '@/vs/platform/log/common/log.js';
import { Registry } from '@/vs/platform/registry/common/platform.js';
import { IUriIdentityService } from '@/vs/platform/uriIdentity/common/uriIdentity.js';
import { IUserDataProfile, ProfileResourceType } from '@/vs/platform/userDataProfile/common/userDataProfile.js';
import { updateIgnoredSettings } from '@/vs/platform/userDataSync/common/settingsMerge.js';
import { ITextModelService } from '@/vs/editor/common/services/resolverService.js';
import { ITextResourceConfigurationService, ITextResourcePropertiesService } from '@/vs/editor/common/services/textResourceConfiguration.js';

import { API_OPEN_EDITOR_COMMAND_ID } from '@/vs/workbench/browser/parts/editor/editorCommands.js';
import { ITreeItemCheckboxState, TreeItemCollapsibleState } from '@/vs/workbench/common/views.js';
import {
    IProfileResource,
    IProfileResourceChildTreeItem,
    IProfileResourceInitializer,
    IProfileResourceTreeItem,
    IUserDataProfileService
} from '@/vs/workbench/services/userDataProfile/common/userDataProfile.js';

interface ISettingsContent {
    settings: string | null;
}

export class SettingsResourceInitializer implements IProfileResourceInitializer {
    constructor(
        @IUserDataProfileService
        private readonly userDataProfileService: IUserDataProfileService,
        @IFileService private readonly fileService: IFileService,
        @ILogService private readonly logService: ILogService
    ) {}

    async initialize(content: string): Promise<void> {
        const settingsContent = JSON.parse(content) as ISettingsContent;
        if (settingsContent.settings === null) {
            this.logService.info(`Initializing Profile: No settings to apply...`);
            return;
        }
        await this.fileService.writeFile(
            this.userDataProfileService.currentProfile.settingsResource,
            VSBuffer.fromString(settingsContent.settings)
        );
    }
}

export class SettingsResource implements IProfileResource {
    constructor(
        @IFileService private readonly fileService: IFileService,
        @ITextModelService private readonly textModelService: ITextModelService,
        @ITextResourcePropertiesService private readonly properties: ITextResourcePropertiesService,
        @ITextResourceConfigurationService private readonly configuration: ITextResourceConfigurationService,
        @ILogService private readonly logService: ILogService
    ) {}

    async getContent(profile: IUserDataProfile): Promise<string> {
        const settingsContent = await this.getSettingsContent(profile);
        return JSON.stringify(settingsContent);
    }

    async getSettingsContent(profile: IUserDataProfile): Promise<ISettingsContent> {
        const localContent = await this.getLocalFileContent(profile);
        if (localContent === null) {
            return { settings: null };
        } else {
            const ignoredSettings = this.getIgnoredSettings();
            const formattingOptions = await this.resolveFormattingOptions(profile.settingsResource);
            const settings = updateIgnoredSettings(localContent || '{}', '{}', ignoredSettings, formattingOptions);
            return { settings };
        }
    }

    async apply(content: string, profile: IUserDataProfile): Promise<void> {
        const settingsContent = JSON.parse(content) as ISettingsContent;
        if (settingsContent.settings === null) {
            this.logService.info(`Importing Profile (${profile.name}): No settings to apply...`);
            return;
        }
        const localSettingsContent = await this.getLocalFileContent(profile);
        const formattingOptions = await this.resolveFormattingOptions(profile.settingsResource);
        const contentToUpdate = updateIgnoredSettings(
            settingsContent.settings,
            localSettingsContent || '{}',
            this.getIgnoredSettings(),
            formattingOptions
        );
        await this.fileService.writeFile(profile.settingsResource, VSBuffer.fromString(contentToUpdate));
    }

    private async resolveFormattingOptions(resource: URI) {
        try {
            const reference = await this.textModelService.createModelReference(resource);
            try {
                const model = reference.object.textEditorModel;
                const { insertSpaces, tabSize } = model.getOptions();
                return { eol: model.getEOL(), insertSpaces, tabSize };
            } finally {
                reference.dispose();
            }
        } catch {
            return {
                eol: this.properties.getEOL(resource),
                insertSpaces: !!this.configuration.getValue(resource, 'editor.insertSpaces'),
                tabSize: this.configuration.getValue<number>(resource, 'editor.tabSize')
            };
        }
    }

    private getIgnoredSettings(): string[] {
        const allSettings = Registry.as<IConfigurationRegistry>(Extensions.Configuration).getConfigurationProperties();
        const ignoredSettings = Object.keys(allSettings).filter(
            (key) =>
                allSettings[key]?.scope === ConfigurationScope.MACHINE ||
                allSettings[key]?.scope === ConfigurationScope.APPLICATION_MACHINE ||
                allSettings[key]?.scope === ConfigurationScope.MACHINE_OVERRIDABLE
        );
        return ignoredSettings;
    }

    private async getLocalFileContent(profile: IUserDataProfile): Promise<string | null> {
        try {
            const content = await this.fileService.readFile(profile.settingsResource);
            return content.value.toString();
        } catch (error) {
            // File not found
            if (
                error instanceof FileOperationError &&
                error.fileOperationResult === FileOperationResult.FILE_NOT_FOUND
            ) {
                return null;
            } else {
                throw error;
            }
        }
    }
}

export class SettingsResourceTreeItem implements IProfileResourceTreeItem {
    readonly type = ProfileResourceType.Settings;
    readonly handle = ProfileResourceType.Settings;
    readonly label = { label: localize('settings', 'Settings') };
    readonly collapsibleState = TreeItemCollapsibleState.Expanded;
    checkbox: ITreeItemCheckboxState | undefined;

    constructor(
        private readonly profile: IUserDataProfile,
        @IUriIdentityService
        private readonly uriIdentityService: IUriIdentityService,
        @IInstantiationService
        private readonly instantiationService: IInstantiationService
    ) {}

    getChildren(): Promise<IProfileResourceChildTreeItem[]> {
        return Promise.resolve([
            {
                handle: this.profile.settingsResource.toString(),
                resourceUri: this.profile.settingsResource,
                collapsibleState: TreeItemCollapsibleState.None,
                parent: this,
                accessibilityInformation: {
                    label: this.uriIdentityService.extUri.basename(this.profile.settingsResource)
                },
                command: {
                    id: API_OPEN_EDITOR_COMMAND_ID,
                    title: '',
                    arguments: [this.profile.settingsResource, undefined, undefined]
                }
            }
        ]);
    }

    async hasContent(): Promise<boolean> {
        const settingsContent = await this.instantiationService
            .createInstance(SettingsResource)
            .getSettingsContent(this.profile);
        return settingsContent.settings !== null;
    }

    async getContent(): Promise<string> {
        return this.instantiationService.createInstance(SettingsResource).getContent(this.profile);
    }

    isFromDefaultProfile(): boolean {
        return !this.profile.isDefault && !!this.profile.useDefaultFlags?.settings;
    }
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { IStringDictionary } from '@vswork/core/common/collections.js';
import { FormattingOptions } from '@vswork/core/common/jsonFormatter.js';
import { URI } from '@vswork/core/common/uri.js';
import { ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import {
    ITextResourceConfigurationService,
    ITextResourcePropertiesService
} from '@vswork/editor/common/services/textResourceConfiguration.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import {
    getDefaultIgnoredSettings,
    IUserDataSyncUtilService
} from '@vswork/platform/userDataSync/common/userDataSync.js';

class UserDataSyncUtilService implements IUserDataSyncUtilService {
    declare readonly _serviceBrand: undefined;

    constructor(
        @IKeybindingService private readonly keybindingsService: IKeybindingService,
        @ITextModelService private readonly textModelService: ITextModelService,
        @ITextResourcePropertiesService
        private readonly textResourcePropertiesService: ITextResourcePropertiesService,
        @ITextResourceConfigurationService
        private readonly textResourceConfigurationService: ITextResourceConfigurationService
    ) {}

    resolveDefaultCoreIgnoredSettings(): Promise<string[]> {
        return Promise.resolve(getDefaultIgnoredSettings(true));
    }

    resolveUserBindings(userBindings: string[]): Promise<IStringDictionary<string>> {
        return asPromise(() => {
            const keys: IStringDictionary<string> = {};
            for (const userbinding of userBindings) {
                keys[userbinding] = this.keybindingsService
                    .resolveUserBinding(userbinding)
                    .map((part) => part.getUserSettingsLabel())
                    .join(' ');
            }
            return keys;
        });
    }

    async resolveFormattingOptions(resource: URI): Promise<FormattingOptions> {
        try {
            const modelReference = await this.textModelService.createModelReference(resource);
            const { insertSpaces, tabSize } = modelReference.object.textEditorModel.getOptions();
            const eol = modelReference.object.textEditorModel.getEOL();
            modelReference.dispose();
            return { eol, insertSpaces, tabSize };
        } catch {
            return {
                eol: this.textResourcePropertiesService.getEOL(resource),
                insertSpaces: !!this.textResourceConfigurationService.getValue(resource, 'editor.insertSpaces'),
                tabSize: this.textResourceConfigurationService.getValue(resource, 'editor.tabSize')
            };
        }
    }
}

registerSingleton(IUserDataSyncUtilService, UserDataSyncUtilService, InstantiationType.Delayed);

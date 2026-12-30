/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { isWeb } from '@vswork/core/common/platform.js';
import { isEqual } from '@vswork/core/common/resources.js';
import { IUserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfile.js';
import { IUserDataAutoSyncService } from '@vswork/platform/userDataSync/common/userDataSync.js';

import { IWorkbenchContribution } from '../../../common/contributions.js';
import { EditorInput } from '../../../common/editor/editorInput.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { IHostService } from '../../../services/host/browser/host.js';
import { KeybindingsEditorInput } from '../../../services/preferences/browser/keybindingsEditorInput.js';
import { SettingsEditor2Input } from '../../../services/preferences/common/preferencesEditorInput.js';

export class UserDataSyncTrigger extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.userDataSyncTrigger';

    constructor(
        @IEditorService editorService: IEditorService,
        @IUserDataProfilesService
        private readonly userDataProfilesService: IUserDataProfilesService,
        @IUserDataAutoSyncService userDataAutoSyncService: IUserDataAutoSyncService,
        @IHostService hostService: IHostService
    ) {
        super();
        const event = Event.filter(
            Event.map(editorService.onDidActiveEditorChange, () =>
                this.getUserDataEditorInputSource(editorService.activeEditor)
            ),
            (source) => source !== undefined
        );
        if (isWeb) {
            this._register(
                Event.debounce<string, string[]>(
                    Event.any<string>(
                        Event.map(hostService.onDidChangeFocus, () => 'windowFocus'),
                        Event.map(event, (source) => source!)
                    ),
                    (last, source) => (last ? [...last, source] : [source]),
                    1000
                )((sources) => userDataAutoSyncService.triggerSync(sources, { skipIfSyncedRecently: true }))
            );
        } else {
            this._register(
                event((source) => userDataAutoSyncService.triggerSync([source!], { skipIfSyncedRecently: true }))
            );
        }
    }

    private getUserDataEditorInputSource(editorInput: EditorInput | undefined): string | undefined {
        if (!editorInput) {
            return undefined;
        }
        if (editorInput instanceof SettingsEditor2Input) {
            return 'settingsEditor';
        }
        if (editorInput instanceof KeybindingsEditorInput) {
            return 'keybindingsEditor';
        }
        const resource = editorInput.resource;
        if (isEqual(resource, this.userDataProfilesService.defaultProfile.settingsResource)) {
            return 'settingsEditor';
        }
        if (isEqual(resource, this.userDataProfilesService.defaultProfile.keybindingsResource)) {
            return 'keybindingsEditor';
        }
        return undefined;
    }
}

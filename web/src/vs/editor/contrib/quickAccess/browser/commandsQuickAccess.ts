/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { stripIcons } from '@/vs/base/common/iconLabels.js';
import { ILocalizedString } from '@/vs/nls.js';
import { isLocalizedString } from '@/vs/platform/action/common/action.js';
import { ICommandService } from '@/vs/platform/commands/common/commands.js';
import { IDialogService } from '@/vs/platform/dialogs/common/dialogs.js';
import { IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@/vs/platform/keybinding/common/keybinding.js';
import {
    AbstractCommandsQuickAccessProvider,
    ICommandQuickPick,
    ICommandsQuickAccessOptions
} from '@/vs/platform/quickinput/browser/commandsQuickAccess.js';
import { ITelemetryService } from '@/vs/platform/telemetry/common/telemetry.js';

import { IEditor } from '@/vs/editor/common/editorCommon.js';

export abstract class AbstractEditorCommandsQuickAccessProvider extends AbstractCommandsQuickAccessProvider {
    constructor(
        options: ICommandsQuickAccessOptions,
        instantiationService: IInstantiationService,
        keybindingService: IKeybindingService,
        commandService: ICommandService,
        telemetryService: ITelemetryService,
        dialogService: IDialogService
    ) {
        super(options, instantiationService, keybindingService, commandService, telemetryService, dialogService);
    }

    /**
     * Subclasses to provide the current active editor control.
     */
    protected abstract activeTextEditorControl: IEditor | undefined;

    protected getCodeEditorCommandPicks(): ICommandQuickPick[] {
        const activeTextEditorControl = this.activeTextEditorControl;
        if (!activeTextEditorControl) {
            return [];
        }

        const editorCommandPicks: ICommandQuickPick[] = [];
        for (const editorAction of activeTextEditorControl.getSupportedActions()) {
            let commandDescription: undefined | ILocalizedString;
            if (editorAction.metadata?.description) {
                if (isLocalizedString(editorAction.metadata.description)) {
                    commandDescription = editorAction.metadata.description;
                } else {
                    commandDescription = {
                        original: editorAction.metadata.description,
                        value: editorAction.metadata.description
                    };
                }
            }
            editorCommandPicks.push({
                commandId: editorAction.id,
                commandAlias: editorAction.alias,
                commandDescription,
                label: stripIcons(editorAction.label) || editorAction.id
            });
        }

        return editorCommandPicks;
    }
}

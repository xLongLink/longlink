/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { KeyCode } from '@vswork/core/common/keyCodes.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IInstantiationService, ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { ICommandQuickPick } from '@vswork/platform/quickinput/browser/commandsQuickAccess.js';
import { Extensions, IQuickAccessRegistry } from '@vswork/platform/quickinput/common/quickAccess.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';

import { EditorAction, registerEditorAction } from '@/vs/editor/browser/editorExtensions.js';
import { ICodeEditorService } from '@/vs/editor/browser/services/codeEditorService.js';
import { IEditor } from '@/vs/editor/common/editorCommon.js';
import { EditorContextKeys } from '@/vs/editor/common/editorContextKeys.js';
import { QuickCommandNLS } from '@/vs/editor/common/standaloneStrings.js';
import { AbstractEditorCommandsQuickAccessProvider } from '@/vs/editor/contrib/quickAccess/browser/commandsQuickAccess.js';

export class StandaloneCommandsQuickAccessProvider extends AbstractEditorCommandsQuickAccessProvider {
    protected get activeTextEditorControl(): IEditor | undefined {
        return this.codeEditorService.getFocusedCodeEditor() ?? undefined;
    }

    constructor(
        @IInstantiationService instantiationService: IInstantiationService,
        @ICodeEditorService private readonly codeEditorService: ICodeEditorService,
        @IKeybindingService keybindingService: IKeybindingService,
        @ICommandService commandService: ICommandService,
        @ITelemetryService telemetryService: ITelemetryService,
        @IDialogService dialogService: IDialogService
    ) {
        super(
            { showAlias: false },
            instantiationService,
            keybindingService,
            commandService,
            telemetryService,
            dialogService
        );
    }

    protected getCommandPicks(): Promise<Array<ICommandQuickPick>> {
        return asPromise(() => this.getCodeEditorCommandPicks());
    }

    protected hasAdditionalCommandPicks(): boolean {
        return false;
    }

    protected getAdditionalCommandPicks(): Promise<ICommandQuickPick[]> {
        return Promise.resolve([]);
    }
}

export class GotoLineAction extends EditorAction {
    static readonly ID = 'editor.action.quickCommand';

    constructor() {
        super({
            id: GotoLineAction.ID,
            label: QuickCommandNLS.quickCommandActionLabel,
            alias: 'Command Palette',
            precondition: undefined,
            kbOpts: { kbExpr: EditorContextKeys.focus, primary: KeyCode.F1, weight: KeybindingWeight.EditorContrib },
            contextMenuOpts: { group: 'z_commands', order: 1 }
        });
    }

    run(accessor: ServicesAccessor): void {
        accessor.get(IQuickInputService).quickAccess.show(StandaloneCommandsQuickAccessProvider.PREFIX);
    }
}

registerEditorAction(GotoLineAction);

Registry.as<IQuickAccessRegistry>(Extensions.Quickaccess).registerQuickAccessProvider({
    ctor: StandaloneCommandsQuickAccessProvider,
    prefix: StandaloneCommandsQuickAccessProvider.PREFIX,
    helpEntries: [{ description: QuickCommandNLS.quickCommandHelp, commandId: GotoLineAction.ID }]
});

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@vswork/core/common/event.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { Extensions, IQuickAccessRegistry } from '@vswork/platform/quickinput/common/quickAccess.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';

import { EditorAction, registerEditorAction, ServicesAccessor } from '@/vs/editor/browser/editorExtensions.js';
import { ICodeEditorService } from '@/vs/editor/browser/services/codeEditorService.js';
import { EditorContextKeys } from '@/vs/editor/common/editorContextKeys.js';
import { GoToLineNLS } from '@/vs/editor/common/standaloneStrings.js';
import { AbstractGotoLineQuickAccessProvider } from '@/vs/editor/contrib/quickAccess/browser/gotoLineQuickAccess.js';

export class StandaloneGotoLineQuickAccessProvider extends AbstractGotoLineQuickAccessProvider {
    protected readonly onDidActiveTextEditorControlChange = Event.None;

    constructor(
        @ICodeEditorService private readonly editorService: ICodeEditorService,
        @IStorageService
        protected override readonly storageService: IStorageService
    ) {
        super();
    }

    protected get activeTextEditorControl() {
        return this.editorService.getFocusedCodeEditor() ?? undefined;
    }
}

export class GotoLineAction extends EditorAction {
    static readonly ID = 'editor.action.gotoLine';

    constructor() {
        super({
            id: GotoLineAction.ID,
            label: GoToLineNLS.gotoLineActionLabel,
            alias: 'Go to Line/Column...',
            precondition: undefined,
            kbOpts: {
                kbExpr: EditorContextKeys.focus,
                primary: KeyMod.CtrlCmd | KeyCode.KeyG,
                mac: { primary: KeyMod.WinCtrl | KeyCode.KeyG },
                weight: KeybindingWeight.EditorContrib
            }
        });
    }

    run(accessor: ServicesAccessor): void {
        accessor.get(IQuickInputService).quickAccess.show(StandaloneGotoLineQuickAccessProvider.GO_TO_LINE_PREFIX);
    }
}

registerEditorAction(GotoLineAction);

Registry.as<IQuickAccessRegistry>(Extensions.Quickaccess).registerQuickAccessProvider({
    ctor: StandaloneGotoLineQuickAccessProvider,
    prefix: StandaloneGotoLineQuickAccessProvider.GO_TO_LINE_PREFIX,
    helpEntries: [{ description: GoToLineNLS.gotoLineActionLabel, commandId: GotoLineAction.ID }]
});

class GotoOffsetAction extends EditorAction {
    static readonly ID = 'editor.action.gotoOffset';

    constructor() {
        super({
            id: GotoOffsetAction.ID,
            label: GoToLineNLS.gotoOffsetActionLabel,
            alias: 'Go to Offset...',
            precondition: undefined
        });
    }

    run(accessor: ServicesAccessor): void {
        accessor.get(IQuickInputService).quickAccess.show(StandaloneGotoLineQuickAccessProvider.GO_TO_OFFSET_PREFIX);
    }
}

registerEditorAction(GotoOffsetAction);

Registry.as<IQuickAccessRegistry>(Extensions.Quickaccess).registerQuickAccessProvider({
    ctor: StandaloneGotoLineQuickAccessProvider,
    prefix: StandaloneGotoLineQuickAccessProvider.GO_TO_OFFSET_PREFIX,
    helpEntries: [{ description: GoToLineNLS.gotoOffsetActionLabel, commandId: GotoOffsetAction.ID }]
});

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '@vswork/ui/base/codicons/codiconStyles.js'; // The codicon symbol styles are defined here and must be loaded
import '@/vs/editor/contrib/symbolIcons/browser/symbolIcons.js'; // The codicon symbol colors are defined here and must be loaded to get colors
import { Event } from '@vswork/core/common/event.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { Extensions, IQuickAccessRegistry } from '@vswork/platform/quickinput/common/quickAccess.js';
import { IQuickInputService, ItemActivation } from '@vswork/platform/quickinput/common/quickInput.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { EditorAction, registerEditorAction } from '@/vs/editor/browser/editorExtensions.js';
import { ICodeEditorService } from '@/vs/editor/browser/services/codeEditorService.js';
import { EditorContextKeys } from '@/vs/editor/common/editorContextKeys.js';
import { ILanguageFeaturesService } from '@/vs/editor/common/services/languageFeatures.js';
import { QuickOutlineNLS } from '@/vs/editor/common/standaloneStrings.js';
import { IOutlineModelService } from '@/vs/editor/contrib/documentSymbols/browser/outlineModel.js';
import { AbstractGotoSymbolQuickAccessProvider } from '@/vs/editor/contrib/quickAccess/browser/gotoSymbolQuickAccess.js';

export class StandaloneGotoSymbolQuickAccessProvider extends AbstractGotoSymbolQuickAccessProvider {
    protected readonly onDidActiveTextEditorControlChange = Event.None;

    constructor(
        @ICodeEditorService private readonly editorService: ICodeEditorService,
        @ILanguageFeaturesService languageFeaturesService: ILanguageFeaturesService,
        @IOutlineModelService outlineModelService: IOutlineModelService
    ) {
        super(languageFeaturesService, outlineModelService);
    }

    protected get activeTextEditorControl() {
        return this.editorService.getFocusedCodeEditor() ?? undefined;
    }
}

export class GotoSymbolAction extends EditorAction {
    static readonly ID = 'editor.action.quickOutline';

    constructor() {
        super({
            id: GotoSymbolAction.ID,
            label: QuickOutlineNLS.quickOutlineActionLabel,
            alias: 'Go to Symbol...',
            precondition: EditorContextKeys.hasDocumentSymbolProvider,
            kbOpts: {
                kbExpr: EditorContextKeys.focus,
                primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyO,
                weight: KeybindingWeight.EditorContrib
            },
            contextMenuOpts: { group: 'navigation', order: 3 }
        });
    }

    run(accessor: ServicesAccessor): void {
        accessor
            .get(IQuickInputService)
            .quickAccess.show(AbstractGotoSymbolQuickAccessProvider.PREFIX, { itemActivation: ItemActivation.NONE });
    }
}

registerEditorAction(GotoSymbolAction);

Registry.as<IQuickAccessRegistry>(Extensions.Quickaccess).registerQuickAccessProvider({
    ctor: StandaloneGotoSymbolQuickAccessProvider,
    prefix: AbstractGotoSymbolQuickAccessProvider.PREFIX,
    helpEntries: [
        {
            description: QuickOutlineNLS.quickOutlineActionLabel,
            prefix: AbstractGotoSymbolQuickAccessProvider.PREFIX,
            commandId: GotoSymbolAction.ID
        },
        {
            description: QuickOutlineNLS.quickOutlineByCategoryActionLabel,
            prefix: AbstractGotoSymbolQuickAccessProvider.PREFIX_BY_CATEGORY
        }
    ]
});

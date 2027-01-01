/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@/vs/base/common/errors.js';
import { Event } from '@/vs/base/common/event.js';
import { KeyCode, KeyMod } from '@/vs/base/common/keyCodes.js';
import { localize, localize2 } from '@/vs/nls.js';
import { IRange } from '@/vs/editor/common/core/range.js';
import { IQuickAccessTextEditorContext } from '@/vs/editor/contrib/quickAccess/browser/editorNavigationQuickAccess.js';
import { AbstractGotoLineQuickAccessProvider } from '@/vs/editor/contrib/quickAccess/browser/gotoLineQuickAccess.js';
import { Action2, registerAction2 } from '@/vs/platform/actions/common/actions.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { ITextEditorOptions } from '@/vs/platform/editor/common/editor.js';
import { ServicesAccessor } from '@/vs/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@/vs/platform/keybinding/common/keybindingsRegistry.js';
import {
    Extensions as QuickAccessExtensions,
    IQuickAccessRegistry
} from '@/vs/platform/quickinput/common/quickAccess.js';
import { IKeyMods, IQuickInputService } from '@/vs/platform/quickinput/common/quickInput.js';
import { Registry } from '@/vs/platform/registry/common/platform.js';
import { IStorageService } from '@/vs/platform/storage/common/storage.js';

import { IWorkbenchEditorConfiguration } from '@/vs/workbench/common/editor.js';
import { IEditorService, SIDE_GROUP } from '@/vs/workbench/services/editor/common/editorService.js';

export class GotoLineQuickAccessProvider extends AbstractGotoLineQuickAccessProvider {
    protected readonly onDidActiveTextEditorControlChange: Event<void>;

    constructor(
        @IEditorService private readonly editorService: IEditorService,
        @IConfigurationService
        private readonly configurationService: IConfigurationService,
        @IStorageService
        protected override readonly storageService: IStorageService
    ) {
        super();
        this.onDidActiveTextEditorControlChange = this.editorService.onDidActiveEditorChange;
    }

    private get configuration() {
        const editorConfig = this.configurationService.getValue<IWorkbenchEditorConfiguration>().workbench?.editor;

        return { openEditorPinned: !editorConfig?.enablePreviewFromQuickOpen || !editorConfig?.enablePreview };
    }

    protected get activeTextEditorControl() {
        return this.editorService.activeTextEditorControl;
    }

    protected override gotoLocation(
        context: IQuickAccessTextEditorContext,
        options: { range: IRange; keyMods: IKeyMods; forceSideBySide?: boolean; preserveFocus?: boolean }
    ): void {
        // Check for sideBySide use
        if (
            (options.keyMods.alt ||
                (this.configuration.openEditorPinned && options.keyMods.ctrlCmd) ||
                options.forceSideBySide) &&
            this.editorService.activeEditor
        ) {
            context.restoreViewState?.(); // since we open to the side, restore view state in this editor

            const editorOptions: ITextEditorOptions = {
                selection: options.range,
                pinned: options.keyMods.ctrlCmd || this.configuration.openEditorPinned,
                preserveFocus: options.preserveFocus
            };

            this.editorService
                .openEditor(this.editorService.activeEditor, editorOptions, SIDE_GROUP)
                ?.catch(onUnexpectedError);
        }

        // Otherwise let parent handle it
        else {
            super.gotoLocation(context, options);
        }
    }
}

class GotoLineAction extends Action2 {
    static readonly ID = 'workbench.action.gotoLine';

    constructor() {
        super({
            id: GotoLineAction.ID,
            title: localize2('gotoLine', 'Go to Line/Column...'),
            f1: true,
            keybinding: {
                weight: KeybindingWeight.WorkbenchContrib,
                when: null,
                primary: KeyMod.CtrlCmd | KeyCode.KeyG,
                mac: { primary: KeyMod.WinCtrl | KeyCode.KeyG }
            }
        });
    }

    run(accessor: ServicesAccessor): Promise<void> {
        accessor.get(IQuickInputService).quickAccess.show(GotoLineQuickAccessProvider.GO_TO_LINE_PREFIX);
        return Promise.resolve();
    }
}

registerAction2(GotoLineAction);

Registry.as<IQuickAccessRegistry>(QuickAccessExtensions.Quickaccess).registerQuickAccessProvider({
    ctor: GotoLineQuickAccessProvider,
    prefix: AbstractGotoLineQuickAccessProvider.GO_TO_LINE_PREFIX,
    placeholder: localize(
        'gotoLineQuickAccessPlaceholder',
        'Type the line number and optional column to go to (e.g. :42:5 for line 42, column 5). Type :: to go to a character offset (e.g. ::1024 for character 1024 from the start of the file). Use negative values to navigate backwards.'
    ),
    helpEntries: [{ description: localize('gotoLineQuickAccess', 'Go to Line/Column'), commandId: GotoLineAction.ID }]
});

class GotoOffsetAction extends Action2 {
    static readonly ID = 'workbench.action.gotoOffset';

    constructor() {
        super({ id: GotoOffsetAction.ID, title: localize2('gotoOffset', 'Go to Offset...'), f1: true });
    }

    run(accessor: ServicesAccessor): Promise<void> {
        accessor.get(IQuickInputService).quickAccess.show(GotoLineQuickAccessProvider.GO_TO_OFFSET_PREFIX);
        return Promise.resolve();
    }
}

registerAction2(GotoOffsetAction);

Registry.as<IQuickAccessRegistry>(QuickAccessExtensions.Quickaccess).registerQuickAccessProvider({
    ctor: GotoLineQuickAccessProvider,
    prefix: GotoLineQuickAccessProvider.GO_TO_OFFSET_PREFIX,
    placeholder: localize(
        'gotoLineQuickAccessPlaceholder',
        'Type the line number and optional column to go to (e.g. :42:5 for line 42, column 5). Type :: to go to a character offset (e.g. ::1024 for character 1024 from the start of the file). Use negative values to navigate backwards.'
    ),
    helpEntries: [{ description: localize('gotoOffsetQuickAccess', 'Go to Offset'), commandId: GotoOffsetAction.ID }]
});

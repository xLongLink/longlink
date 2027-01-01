/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';

import { ICodeEditor } from '@/vs/editor/browser/editorBrowser.js';
import {
    EditorCommand,
    EditorContributionInstantiation,
    registerEditorCommand,
    registerEditorContribution,
    ServicesAccessor
} from '@/vs/editor/browser/editorExtensions.js';
import { registerEditorFeature } from '@/vs/editor/common/editorFeatures.js';
import { DefaultDropProvidersFeature } from '@/vs/editor/contrib/dropOrPasteInto/browser/defaultProviders.js';
import { changeDropTypeCommandId, DropIntoEditorController, dropWidgetVisibleCtx } from '@/vs/editor/contrib/dropOrPasteInto/browser/dropIntoEditorController.js';

registerEditorContribution(
    DropIntoEditorController.ID,
    DropIntoEditorController,
    EditorContributionInstantiation.BeforeFirstInteraction
);
registerEditorFeature(DefaultDropProvidersFeature);

registerEditorCommand(
    new (class extends EditorCommand {
        constructor() {
            super({
                id: changeDropTypeCommandId,
                precondition: dropWidgetVisibleCtx,
                kbOpts: { weight: KeybindingWeight.EditorContrib, primary: KeyMod.CtrlCmd | KeyCode.Period }
            });
        }

        public override runEditorCommand(_accessor: ServicesAccessor, editor: ICodeEditor, _args: unknown) {
            DropIntoEditorController.get(editor)?.changeDropType();
        }
    })()
);

registerEditorCommand(
    new (class extends EditorCommand {
        constructor() {
            super({
                id: 'editor.hideDropWidget',
                precondition: dropWidgetVisibleCtx,
                kbOpts: { weight: KeybindingWeight.EditorContrib, primary: KeyCode.Escape }
            });
        }

        public override runEditorCommand(_accessor: ServicesAccessor, editor: ICodeEditor, _args: unknown) {
            DropIntoEditorController.get(editor)?.clearWidgets();
        }
    })()
);

export type PreferredDropConfiguration = string;

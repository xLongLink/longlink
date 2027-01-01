/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCode } from '@/vs/base/common/keyCodes.js';
import {
    EditorContributionInstantiation,
    registerEditorContribution
} from '@/vs/editor/browser/editorExtensions.js';
import { ICodeEditorService } from '@/vs/editor/browser/services/codeEditorService.js';
import { EditorContextKeys } from '@/vs/editor/common/editorContextKeys.js';
import { ContextKeyExpr } from '@/vs/platform/contextkey/common/contextkey.js';
import { KeybindingsRegistry, KeybindingWeight } from '@/vs/platform/keybinding/common/keybindingsRegistry.js';

import { EmptyEditorHintVisible, EmptyTextEditorHintContribution } from '@/vs/workbench/contrib/codeEditor/browser/emptyTextEditorHint/emptyTextEditorHintController.js';

registerEditorContribution(
    EmptyTextEditorHintContribution.ID,
    EmptyTextEditorHintContribution,
    EditorContributionInstantiation.Eager
); // eager because it needs to render a help message

KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'editor.action.hideEmptyEditorHint',
    // Below other editor contributions, so Escape still closes their widgets first
    weight: KeybindingWeight.EditorContrib - 50,
    primary: KeyCode.Escape,
    when: ContextKeyExpr.and(
        EmptyEditorHintVisible,
        EditorContextKeys.editorTextFocus,
        EditorContextKeys.hasNonEmptySelection.toNegated(),
        EditorContextKeys.hasMultipleSelections.toNegated()
    ),
    handler: (accessor) => {
        accessor
            .get(ICodeEditorService)
            .getFocusedCodeEditor()
            ?.getContribution<EmptyTextEditorHintContribution>(EmptyTextEditorHintContribution.ID)
            ?.closeHint();
    }
});

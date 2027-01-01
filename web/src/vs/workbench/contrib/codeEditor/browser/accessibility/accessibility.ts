/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import '@/vs/workbench/contrib/codeEditor/browser/accessibility/accessibility.css';
import { alert } from '@vswork/ui/base/aria/aria.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import * as nls from '@vswork/core/nls.js';
import { ICodeEditorService } from '@vswork/editor/browser/services/codeEditorService.js';
import { CursorColumns } from '@vswork/editor/common/core/cursorColumns.js';
import { EditorContextKeys } from '@vswork/editor/common/editorContextKeys.js';
import { AccessibilityHelpNLS } from '@vswork/editor/common/standaloneStrings.js';
import {
    CONTEXT_ACCESSIBILITY_MODE_ENABLED,
    IAccessibilityService
} from '@vswork/platform/accessibility/common/accessibility.js';
import { Action2, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { ConfigurationTarget, IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';

import { accessibilityHelpIsShown } from '@/vs/workbench/contrib/accessibility/browser/accessibilityConfiguration.js';

class ToggleScreenReaderMode extends Action2 {
    constructor() {
        super({
            id: 'editor.action.toggleScreenReaderAccessibilityMode',
            title: nls.localize2('toggleScreenReaderMode', 'Toggle Screen Reader Accessibility Mode'),
            metadata: {
                description: nls.localize2(
                    'toggleScreenReaderModeDescription',
                    'Toggles an optimized mode for usage with screen readers, braille devices, and other assistive technologies.'
                )
            },
            f1: true,
            keybinding: [
                {
                    primary: KeyMod.CtrlCmd | KeyCode.KeyE,
                    weight: KeybindingWeight.WorkbenchContrib + 10,
                    when: accessibilityHelpIsShown
                },
                {
                    primary: KeyMod.Alt | KeyCode.F1 | KeyMod.Shift,
                    linux: { primary: KeyMod.Alt | KeyCode.F4 | KeyMod.Shift },
                    weight: KeybindingWeight.WorkbenchContrib + 10
                }
            ]
        });
    }

    run(accessor: ServicesAccessor): Promise<void> {
        const accessibiiltyService = accessor.get(IAccessibilityService);
        const configurationService = accessor.get(IConfigurationService);
        const isScreenReaderOptimized = accessibiiltyService.isScreenReaderOptimized();
        configurationService
            .updateValue(
                'editor.accessibilitySupport',
                isScreenReaderOptimized ? 'off' : 'on',
                ConfigurationTarget.USER
            )
            ?.catch(onUnexpectedError);
        alert(
            isScreenReaderOptimized
                ? AccessibilityHelpNLS.screenReaderModeDisabled
                : AccessibilityHelpNLS.screenReaderModeEnabled
        );
        return Promise.resolve();
    }
}

registerAction2(ToggleScreenReaderMode);

class AnnounceCursorPosition extends Action2 {
    constructor() {
        super({
            id: 'editor.action.announceCursorPosition',
            title: nls.localize2('announceCursorPosition', 'Announce Cursor Position'),
            f1: true,
            metadata: {
                description: nls.localize2(
                    'announceCursorPosition.description',
                    'Announce the current cursor position (line and column) via screen reader.'
                )
            },
            keybinding: {
                primary: KeyMod.CtrlCmd | KeyMod.Alt | KeyMod.Shift | KeyCode.KeyG,
                weight: KeybindingWeight.WorkbenchContrib + 10,
                when: ContextKeyExpr.and(EditorContextKeys.editorTextFocus, CONTEXT_ACCESSIBILITY_MODE_ENABLED)
            }
        });
    }

    run(accessor: ServicesAccessor): Promise<void> {
        const codeEditorService = accessor.get(ICodeEditorService);
        const editor = codeEditorService.getFocusedCodeEditor();
        if (!editor) {
            return Promise.resolve();
        }
        const position = editor.getPosition();
        const model = editor.getModel();
        if (!position || !model) {
            return Promise.resolve();
        }
        // Use visible column to match status bar display (accounts for tabs)
        const tabSize = model.getOptions().tabSize;
        const lineContent = model.getLineContent(position.lineNumber);
        const visibleColumn = CursorColumns.visibleColumnFromColumn(lineContent, position.column, tabSize) + 1;
        alert(nls.localize('screenReader.lineColPosition', 'Line {0}, Column {1}', position.lineNumber, visibleColumn));
        return Promise.resolve();
    }
}

registerAction2(AnnounceCursorPosition);

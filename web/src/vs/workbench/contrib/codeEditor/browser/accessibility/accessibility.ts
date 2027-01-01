/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@/vs/base/common/errors.js';
import '@/vs/workbench/contrib/codeEditor/browser/accessibility/accessibility.css';
import { alert } from '@/ui/base/aria/aria.js';
import { KeyCode, KeyMod } from '@/vs/base/common/keyCodes.js';
import * as nls from '@/vs/nls.js';
import { ICodeEditorService } from '@/vs/editor/browser/services/codeEditorService.js';
import { CursorColumns } from '@/vs/editor/common/core/cursorColumns.js';
import { EditorContextKeys } from '@/vs/editor/common/editorContextKeys.js';
import { AccessibilityHelpNLS } from '@/vs/editor/common/standaloneStrings.js';
import {
    CONTEXT_ACCESSIBILITY_MODE_ENABLED,
    IAccessibilityService
} from '@/vs/platform/accessibility/common/accessibility.js';
import { Action2, registerAction2 } from '@/vs/platform/actions/common/actions.js';
import { ConfigurationTarget, IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { ContextKeyExpr } from '@/vs/platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '@/vs/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@/vs/platform/keybinding/common/keybindingsRegistry.js';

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

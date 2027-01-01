/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDisposable } from '@vswork/core/common/lifecycle.js';
import { EditorExtensionsRegistry } from '@vswork/editor/browser/editorExtensions.js';
import { ICodeEditorWidgetOptions } from '@vswork/editor/browser/widget/codeEditor/codeEditorWidget.js';
import { IEditorOptions } from '@vswork/editor/common/config/editorOptions.js';
import { ContextMenuController } from '@vswork/editor/contrib/contextmenu/browser/contextmenu.js';
import { SuggestController } from '@vswork/editor/contrib/suggest/browser/suggestController.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import {
    editorSelectionBackground,
    inputBackground,
    inputForeground,
    selectionBackground
} from '@vswork/platform/theme/common/colorRegistry.js';
import { registerThemingParticipant } from '@vswork/platform/theme/common/themeService.js';

import { MenuPreventer } from '@/vs/workbench/contrib/codeEditor/browser/menuPreventer.js';
import { SelectionClipboardContributionID } from '@/vs/workbench/contrib/codeEditor/browser/selectionClipboard.js';

export function getSimpleEditorOptions(configurationService: IConfigurationService): IEditorOptions {
    return {
        wordWrap: 'on',
        overviewRulerLanes: 0,
        glyphMargin: false,
        lineNumbers: 'off',
        folding: false,
        selectOnLineNumbers: false,
        hideCursorInOverviewRuler: true,
        selectionHighlight: false,
        scrollbar: { horizontal: 'hidden', alwaysConsumeMouseWheel: false },
        lineDecorationsWidth: 0,
        overviewRulerBorder: false,
        scrollBeyondLastLine: false,
        renderLineHighlight: 'none',
        fixedOverflowWidgets: true,
        acceptSuggestionOnEnter: 'smart',
        dragAndDrop: false,
        revealHorizontalRightPadding: 5,
        minimap: { enabled: false },
        guides: { indentation: false },
        wordSegmenterLocales: configurationService.getValue<string | string[]>('editor.wordSegmenterLocales'),
        accessibilitySupport: configurationService.getValue<'auto' | 'off' | 'on'>('editor.accessibilitySupport'),
        cursorBlinking: configurationService.getValue<'blink' | 'smooth' | 'phase' | 'expand' | 'solid'>(
            'editor.cursorBlinking'
        ),
        editContext: configurationService.getValue<boolean>('editor.editContext'),
        defaultColorDecorators: 'never',
        allowVariableLineHeights: false,
        allowVariableFonts: false,
        allowVariableFontsInAccessibilityMode: false
    };
}

export function getSimpleCodeEditorWidgetOptions(): ICodeEditorWidgetOptions {
    return {
        isSimpleWidget: true,
        contributions: EditorExtensionsRegistry.getSomeEditorContributions([
            MenuPreventer.ID,
            SelectionClipboardContributionID,
            ContextMenuController.ID,
            SuggestController.ID
        ])
    };
}

/**
 * Should be called to set the styling on editors that are appearing as just input boxes
 * @param editorContainerSelector An element selector that will match the container of the editor
 */
export function setupSimpleEditorSelectionStyling(editorContainerSelector: string): IDisposable {
    // Override styles in selections.ts
    return registerThemingParticipant((theme, collector) => {
        const selectionBackgroundColor = theme.getColor(selectionBackground);

        if (selectionBackgroundColor) {
            // Override inactive selection bg
            const inputBackgroundColor = theme.getColor(inputBackground);
            if (inputBackgroundColor) {
                collector.addRule(
                    `${editorContainerSelector} .monaco-editor-background { background-color: ${String(inputBackgroundColor)}; } `
                );
                collector.addRule(
                    `${editorContainerSelector} .monaco-editor .selected-text { background-color: ${String(inputBackgroundColor.transparent(0.4))}; }`
                );
            }

            // Override selected fg
            const inputForegroundColor = theme.getColor(inputForeground);
            if (inputForegroundColor) {
                collector.addRule(
                    `${editorContainerSelector} .monaco-editor .view-line span.inline-selected-text { color: ${String(inputForegroundColor)}; }`
                );
            }

            collector.addRule(
                `${editorContainerSelector} .monaco-editor .focused .selected-text { background-color: ${String(selectionBackgroundColor)}; }`
            );
        } else {
            // Use editor selection color if theme has not set a selection background color
            collector.addRule(
                `${editorContainerSelector} .monaco-editor .focused .selected-text { background-color: ${String(theme.getColor(editorSelectionBackground))}; }`
            );
        }
    });
}

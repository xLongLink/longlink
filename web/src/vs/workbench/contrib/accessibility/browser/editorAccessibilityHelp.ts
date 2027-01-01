/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@vswork/core/common/lifecycle.js';
import { localize } from '@vswork/core/nls.js';
import { ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import { ICodeEditorService } from '@vswork/editor/browser/services/codeEditorService.js';
import { EditorOption } from '@vswork/editor/common/config/editorOptions.js';
import { AccessibilityHelpNLS } from '@vswork/editor/common/standaloneStrings.js';
import {
    AccessibleViewProviderId,
    AccessibleViewType,
    IAccessibleViewContentProvider,
    IAccessibleViewOptions,
    IAccessibleViewService
} from '@vswork/platform/accessibility/browser/accessibleView.js';
import { IAccessibilityService } from '@vswork/platform/accessibility/common/accessibility.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';

import { CommentAccessibilityHelpNLS } from '@/vs/workbench/contrib/comments/browser/commentsAccessibility.js';
import { CommentContextKeys } from '@/vs/workbench/contrib/comments/common/commentContextKeys.js';
import { NEW_UNTITLED_FILE_COMMAND_ID } from '@/vs/workbench/contrib/files/browser/fileConstants.js';
import { HasSpeechProvider } from '@/vs/workbench/contrib/speech/common/speechService.js';
import { AccessibilityVerbositySettingId } from '@/vs/workbench/contrib/accessibility/browser/accessibilityConfiguration.js';
import { AccessibilityHelpAction } from '@/vs/workbench/contrib/accessibility/browser/accessibleViewActions.js';

export class EditorAccessibilityHelpContribution extends Disposable {
    static readonly ID = 'workbench.contrib.editorAccessibilityHelp';
    constructor() {
        super();
        this._register(
            AccessibilityHelpAction.addImplementation(90, 'editor', async (accessor) => {
                const codeEditorService = accessor.get(ICodeEditorService);
                const accessibleViewService = accessor.get(IAccessibleViewService);
                const instantiationService = accessor.get(IInstantiationService);
                const commandService = accessor.get(ICommandService);
                let codeEditor = codeEditorService.getActiveCodeEditor() || codeEditorService.getFocusedCodeEditor();
                if (!codeEditor) {
                    await commandService.executeCommand(NEW_UNTITLED_FILE_COMMAND_ID);
                    codeEditor = codeEditorService.getActiveCodeEditor()!;
                }
                accessibleViewService.show(
                    instantiationService.createInstance(EditorAccessibilityHelpProvider, codeEditor)
                );
            })
        );
    }
}

class EditorAccessibilityHelpProvider extends Disposable implements IAccessibleViewContentProvider {
    id = AccessibleViewProviderId.Editor;
    onClose() {
        this._editor.focus();
    }
    options: IAccessibleViewOptions = {
        type: AccessibleViewType.Help,
        readMoreUrl: 'https://go.microsoft.com/fwlink/?linkid=851010'
    };
    verbositySettingKey = AccessibilityVerbositySettingId.Editor;
    constructor(
        private readonly _editor: ICodeEditor,
        @IKeybindingService private readonly _keybindingService: IKeybindingService,
        @IContextKeyService private readonly _contextKeyService: IContextKeyService,
        @IAccessibilityService
        private readonly accessibilityService: IAccessibilityService,
        @IConfigurationService
        private readonly _configurationService: IConfigurationService
    ) {
        super();
    }

    provideContent(): string {
        const options = this._editor.getOptions();
        const content = [];

        if (options.get(EditorOption.inDiffEditor)) {
            if (options.get(EditorOption.readOnly)) {
                content.push(AccessibilityHelpNLS.readonlyDiffEditor);
            } else {
                content.push(AccessibilityHelpNLS.editableDiffEditor);
            }
        } else {
            if (options.get(EditorOption.readOnly)) {
                content.push(AccessibilityHelpNLS.readonlyEditor);
            } else {
                content.push(AccessibilityHelpNLS.editableEditor);
            }
        }
        if (
            this.accessibilityService.isScreenReaderOptimized() &&
            this._configurationService.getValue('accessibility.windowTitleOptimized')
        ) {
            content.push(AccessibilityHelpNLS.defaultWindowTitleIncludesEditorState);
        } else {
            content.push(AccessibilityHelpNLS.defaultWindowTitleExcludingEditorState);
        }
        content.push(
            localize(
                'editor.simpleFileDialogSelectInitialPath',
                'In the simple file dialog, the pre-filled path is selected when a screen reader is detected, so typing replaces it. Change this with the files.simpleDialog.selectInitialPath setting.'
            )
        );
        content.push(AccessibilityHelpNLS.toolbar);
        content.push(
            localize(
                'editorType.openToSideHelp',
                'In the Reopen Editor With menu, hold Alt to show alternatives labelled with (Open to the Side) after the editor name. On Windows and Linux, Shift also works. Native menus select the alternative when the menu opens; custom menus update while open. Click an entry or press Enter to run the displayed action. Editors that cannot be split do not offer this alternative for their current type. Switching editor types preserves the selection when supported by the editor.'
            )
        );

        content.push(AccessibilityHelpNLS.listSignalSounds);
        content.push(AccessibilityHelpNLS.listAlerts);
        content.push(AccessibilityHelpNLS.announceCursorPosition);
        content.push(AccessibilityHelpNLS.focusNotifications);

        const commentCommandInfo = getCommentCommandInfo(
            this._keybindingService,
            this._contextKeyService,
            this._editor
        );
        if (commentCommandInfo) {
            content.push(commentCommandInfo);
        }

        content.push(AccessibilityHelpNLS.suggestActions);
        content.push(AccessibilityHelpNLS.acceptSuggestAction);
        content.push(AccessibilityHelpNLS.toggleSuggestionFocus);

        if (!options.get(EditorOption.readOnly)) {
            content.push(
                localize(
                    'editor.hideEmptyEditorHint',
                    'In an empty editor, hide the empty editor hint for this file{0}.',
                    '<keybinding:editor.action.hideEmptyEditorHint>'
                )
            );
            const dictationInfo = getDictationInfo(this._contextKeyService);
            if (dictationInfo) {
                content.push(dictationInfo);
            }
        }

        if (options.get(EditorOption.stickyScroll).enabled) {
            content.push(AccessibilityHelpNLS.stickScroll);
        }

        if (options.get(EditorOption.tabFocusMode)) {
            content.push(AccessibilityHelpNLS.tabFocusModeOnMsg);
        } else {
            content.push(AccessibilityHelpNLS.tabFocusModeOffMsg);
        }
        content.push(getEditorGroupKeyRepeatInfo());
        content.push(AccessibilityHelpNLS.codeFolding);
        content.push(AccessibilityHelpNLS.intellisense);
        content.push(AccessibilityHelpNLS.showOrFocusHover);
        content.push(AccessibilityHelpNLS.goToSymbol);
        content.push(AccessibilityHelpNLS.startDebugging);
        content.push(AccessibilityHelpNLS.setBreakpoint);
        content.push(AccessibilityHelpNLS.debugExecuteSelection);
        content.push(AccessibilityHelpNLS.addToWatch);
        return content.join('\n');
    }
}

/** How the arrow of the default shortcuts of Focus and Move Editor Group, which only these start, repeats them. */
export function getEditorGroupKeyRepeatInfo(): string {
    return localize(
        'editor.groupKeyRepeat',
        "For a second after the default shortcut Ctrl+K Ctrl+arrow (Cmd+K Cmd+arrow on macOS) focuses an editor group, or Ctrl+K arrow (Cmd+K arrow on macOS) moves one, Ctrl+arrow (Cmd+arrow on macOS) or an arrow alone, respectively, does so again in that arrow's direction, and each repeat restarts the second; a remapped shortcut does not start this."
    );
}

export function getCommentCommandInfo(
    keybindingService: IKeybindingService,
    contextKeyService: IContextKeyService,
    editor: ICodeEditor
): string | undefined {
    const editorContext = contextKeyService.getContext(editor.getDomNode());
    if (editorContext.getValue<boolean>(CommentContextKeys.activeEditorHasCommentingRange.key)) {
        return [
            CommentAccessibilityHelpNLS.intro,
            CommentAccessibilityHelpNLS.addComment,
            CommentAccessibilityHelpNLS.nextCommentThread,
            CommentAccessibilityHelpNLS.previousCommentThread,
            CommentAccessibilityHelpNLS.nextRange,
            CommentAccessibilityHelpNLS.previousRange
        ].join('\n');
    }
    return undefined;
}

export function getDictationInfo(contextKeyService: IContextKeyService): string | undefined {
    if (HasSpeechProvider.getValue(contextKeyService)) {
        return AccessibilityHelpNLS.editorDictation;
    }
    return undefined;
}

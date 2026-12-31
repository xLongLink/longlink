/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as nls from '@vswork/core/nls.js';

export const AccessibilityHelpNLS = {
    accessibilityHelpTitle: nls.localize('accessibilityHelpTitle', 'Accessibility Help'),
    openingDocs: nls.localize('openingDocs', 'Opening the Accessibility documentation page.'),
    readonlyDiffEditor: nls.localize('readonlyDiffEditor', 'You are in a read-only pane of a diff editor.'),
    editableDiffEditor: nls.localize('editableDiffEditor', 'You are in a pane of a diff editor.'),
    readonlyEditor: nls.localize('readonlyEditor', 'You are in a read-only code editor.'),
    editableEditor: nls.localize('editableEditor', 'You are in a code editor.'),
    defaultWindowTitleIncludesEditorState: nls.localize(
        'defaultWindowTitleIncludesEditorState',
        'activeEditorState - such as modified, problems, and more, is included as a part of the window.title setting by default. Disable it with accessibility.windowTitleOptimized.'
    ),
    defaultWindowTitleExcludingEditorState: nls.localize(
        'defaultWindowTitleExcludingEditorState',
        'activeEditorState - such as modified, problems, and more, is currently not included as a part of the window.title setting by default. Enable it with accessibility.windowTitleOptimized.'
    ),
    toolbar: nls.localize(
        'toolbar',
        "Around the workbench, when the screen reader announces you've landed in a toolbar, use narrow keys to navigate between the toolbar's actions."
    ),
    changeConfigToOnMac: nls.localize(
        'changeConfigToOnMac',
        'Configure the application to be optimized for usage with a Screen Reader (Command+E).'
    ),
    changeConfigToOnWinLinux: nls.localize(
        'changeConfigToOnWinLinux',
        'Configure the application to be optimized for usage with a Screen Reader (Control+E).'
    ),
    auto_on: nls.localize('auto_on', 'The application is configured to be optimized for usage with a Screen Reader.'),
    auto_off: nls.localize(
        'auto_off',
        'The application is configured to never be optimized for usage with a Screen Reader.'
    ),
    screenReaderModeEnabled: nls.localize('screenReaderModeEnabled', 'Screen Reader Optimized Mode enabled.'),
    screenReaderModeDisabled: nls.localize('screenReaderModeDisabled', 'Screen Reader Optimized Mode disabled.'),
    tabFocusModeOnMsg: nls.localize(
        'tabFocusModeOnMsg',
        'Pressing Tab in the current editor will move focus to the next focusable element. Toggle this behavior{0}.',
        '<keybinding:editor.action.toggleTabFocusMode>'
    ),
    tabFocusModeOffMsg: nls.localize(
        'tabFocusModeOffMsg',
        'Pressing Tab in the current editor will insert the tab character. Toggle this behavior{0}.',
        '<keybinding:editor.action.toggleTabFocusMode>'
    ),
    stickScroll: nls.localize(
        'stickScrollKb',
        'Focus Sticky Scroll{0} to focus the currently nested scopes.',
        '<keybinding:editor.action.focusStickyDebugConsole>'
    ),
    suggestActions: nls.localize(
        'suggestActionsKb',
        'Trigger the suggest widget{0} to show possible inline suggestions.',
        '<keybinding:editor.action.triggerSuggest>'
    ),
    acceptSuggestAction: nls.localize(
        'acceptSuggestAction',
        'Accept suggestion{0} to accept the currently selected suggestion.',
        '<keybinding:acceptSelectedSuggestion>'
    ),
    toggleSuggestionFocus: nls.localize(
        'toggleSuggestionFocus',
        'Toggle focus between the suggest widget and the editor{0} and toggle details focus with{1} to learn more about the suggestion.',
        '<keybinding:focusSuggestion>',
        '<keybinding:toggleSuggestionFocus>'
    ),
    codeFolding: nls.localize(
        'codeFolding',
        "Use code folding to collapse blocks of code and focus on the code you're interested in via the Toggle Folding Command{0}.",
        '<keybinding:editor.toggleFold>'
    ),
    intellisense: nls.localize(
        'intellisense',
        'Use Intellisense to improve coding efficiency and reduce errors. Trigger suggestions{0}.',
        '<keybinding:editor.action.triggerSuggest>'
    ),
    showOrFocusHover: nls.localize(
        'showOrFocusHover',
        'Show or focus the hover{0} to read information about the current symbol.',
        '<keybinding:editor.action.showHover>'
    ),
    goToSymbol: nls.localize(
        'goToSymbol',
        'Go to Symbol{0} to quickly navigate between symbols in the current file.',
        '<keybinding:workbench.action.gotoSymbol>'
    ),
    showAccessibilityHelpAction: nls.localize('showAccessibilityHelpAction', 'Show Accessibility Help'),
    listSignalSounds: nls.localize(
        'listSignalSoundsCommand',
        'Run the command: List Signal Sounds for an overview of all sounds and their current status.'
    ),
    listAlerts: nls.localize(
        'listAnnouncementsCommand',
        'Run the command: List Signal Announcements for an overview of announcements and their current status.'
    ),
    announceCursorPosition: nls.localize(
        'announceCursorPosition',
        'Run the command: Announce Cursor Position{0} to hear the current line and column.',
        '<keybinding:editor.action.announceCursorPosition>'
    ),
    focusNotifications: nls.localize(
        'focusNotifications',
        'Focus notification toasts{0} to navigate them with the keyboard. Accept the primary action of a focused notification{1}.',
        '<keybinding:notifications.focusToasts>',
        '<keybinding:notification.acceptPrimaryAction>'
    ),
    quickChat: nls.localize(
        'quickChatCommand',
        'Toggle quick chat{0} to open or close a chat session.',
        '<keybinding:workbench.action.quickchat.toggle>'
    ),
    startInlineChat: nls.localize(
        'startInlineChatCommand',
        'Start inline chat{0} to create an in editor chat session.',
        '<keybinding:inlineChat.start>'
    ),
    startDebugging: nls.localize(
        'debug.startDebugging',
        'The Debug: Start Debugging command{0} will start a debug session.',
        '<keybinding:workbench.action.debug.start>'
    ),
    setBreakpoint: nls.localize(
        'debugConsole.setBreakpoint',
        'The Debug: Inline Breakpoint command{0} will set or unset a breakpoint at the current cursor position in the active editor.',
        '<keybinding:editor.debug.action.toggleInlineBreakpoint>'
    ),
    addToWatch: nls.localize(
        'debugConsole.addToWatch',
        'The Debug: Add to Watch command{0} will add the selected text to the watch view.',
        '<keybinding:editor.debug.action.selectionToWatch>'
    ),
    debugExecuteSelection: nls.localize(
        'debugConsole.executeSelection',
        'The Debug: Execute Selection command{0} will execute the selected text in the debug console.',
        '<keybinding:editor.debug.action.selectionToRepl>'
    ),
    chatEditorModification: nls.localize(
        'chatEditorModification',
        'The editor contains pending modifications that have been made by chat.'
    ),
    chatEditorRequestInProgress: nls.localize(
        'chatEditorRequestInProgress',
        'The editor is currently waiting for modifications to be made by chat.'
    ),
    chatEditActions: nls.localize(
        'chatEditing.navigation',
        'Navigate between edits in the editor with navigate previous{0} and next{1} and accept{2}, reject{3} or view the diff{4} for the current change. Accept edits across all files{5}.',
        '<keybinding:chatEditor.action.navigatePrevious>',
        '<keybinding:chatEditor.action.navigateNext>',
        '<keybinding:chatEditor.action.acceptHunk>',
        '<keybinding:chatEditor.action.undoHunk>',
        '<keybinding:chatEditor.action.toggleDiff>',
        '<keybinding:chatEditor.action.acceptAllEdits>'
    ),
    editorDictation: nls.localize(
        'editorDictation',
        'Start or stop dictation in the editor{0}.',
        '<keybinding:workbench.action.editorDictation.start>'
    )
};

export const InspectTokensNLS = { inspectTokensAction: nls.localize('inspectTokens', 'Developer: Inspect Tokens') };

export const GoToLineNLS = {
    gotoLineActionLabel: nls.localize('gotoLineActionLabel', 'Go to Line/Column...'),
    gotoOffsetActionLabel: nls.localize('gotoOffsetActionLabel', 'Go to Offset...')
};

export const QuickHelpNLS = {
    helpQuickAccessActionLabel: nls.localize('helpQuickAccess', 'Show all Quick Access Providers')
};

export const QuickCommandNLS = {
    quickCommandActionLabel: nls.localize('quickCommandActionLabel', 'Command Palette'),
    quickCommandHelp: nls.localize('quickCommandActionHelp', 'Show And Run Commands')
};

export const QuickOutlineNLS = {
    quickOutlineActionLabel: nls.localize('quickOutlineActionLabel', 'Go to Symbol...'),
    quickOutlineByCategoryActionLabel: nls.localize('quickOutlineByCategoryActionLabel', 'Go to Symbol by Category...')
};

export const StandaloneCodeEditorNLS = {
    editorViewAccessibleLabel: nls.localize('editorViewAccessibleLabel', 'Editor content')
};

export const ToggleHighContrastNLS = {
    toggleHighContrast: nls.localize('toggleHighContrast', 'Toggle High Contrast Theme')
};

export const StandaloneServicesNLS = {
    bulkEditServiceSummary: nls.localize('bulkEditServiceSummary', 'Made {0} edits in {1} files')
};

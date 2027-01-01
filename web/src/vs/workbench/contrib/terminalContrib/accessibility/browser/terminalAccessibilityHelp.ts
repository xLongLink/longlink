/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { localize } from '@vswork/core/nls.js';
import {
    AccessibleViewProviderId,
    AccessibleViewType,
    IAccessibleViewContentProvider,
    IAccessibleViewOptions
} from '@vswork/platform/accessibility/browser/accessibleView.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ContextKeyExpr, IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import {
    ShellIntegrationStatus,
    TerminalSettingId,
    WindowsShellType
} from '@vswork/platform/terminal/common/terminal.js';
import type { Terminal } from '@xterm/xterm';

import { AppearanceCustomizationSettings } from '@/vs/workbench/browser/appearanceCustomization/appearanceCustomizationModel.js';
import {
    AccessibilityVerbositySettingId,
    accessibleViewCurrentProviderId,
    accessibleViewIsShown
} from '@/vs/workbench/contrib/accessibility/browser/accessibilityConfiguration.js';
import { AccessibilityCommandId } from '@/vs/workbench/contrib/accessibility/common/accessibilityCommands.js';
import { ITerminalInstance, IXtermTerminal } from '@/vs/workbench/contrib/terminal/browser/terminal.js';
import { TerminalCommandId } from '@/vs/workbench/contrib/terminal/common/terminal.js';
import { TerminalHistoryCommandId } from '@/vs/workbench/contrib/terminalContrib/history/common/terminal.history.js';
import { TerminalLinksCommandId } from '@/vs/workbench/contrib/terminalContrib/links/common/terminal.links.js';
import { TerminalSuggestCommandId } from '@/vs/workbench/contrib/terminalContrib/suggest/common/terminal.suggest.js';
import { TerminalSuggestSettingId } from '@/vs/workbench/contrib/terminalContrib/suggest/common/terminalSuggestConfiguration.js';
import { TerminalAccessibilityCommandId } from '@/vs/workbench/contrib/terminalContrib/accessibility/common/terminal.accessibility.js';
import { TerminalAccessibilitySettingId } from '@/vs/workbench/contrib/terminalContrib/accessibility/common/terminalAccessibilityConfiguration.js';

export const enum ClassName {
    Active = 'active',
    EditorTextArea = 'textarea'
}

export class TerminalAccessibilityHelpProvider extends Disposable implements IAccessibleViewContentProvider {
    id = AccessibleViewProviderId.TerminalHelp;
    private readonly _hasShellIntegration: boolean = false;
    onClose() {
        const expr = ContextKeyExpr.and(
            accessibleViewIsShown,
            ContextKeyExpr.equals(accessibleViewCurrentProviderId.key, AccessibleViewProviderId.TerminalHelp)
        );
        if (expr?.evaluate(this._contextKeyService.getContext(null))) {
            this._commandService
                .executeCommand(TerminalAccessibilityCommandId.FocusAccessibleBuffer)
                ?.catch(onUnexpectedError);
        } else {
            this._instance.focus();
        }
        this.dispose();
    }
    options: IAccessibleViewOptions = {
        type: AccessibleViewType.Help,
        readMoreUrl: 'https://code.visualstudio.com/docs/editor/accessibility#_terminal-accessibility'
    };
    verbositySettingKey = AccessibilityVerbositySettingId.Terminal;

    constructor(
        private readonly _instance: Pick<
            ITerminalInstance,
            'shellType' | 'capabilities' | 'onDidRequestFocus' | 'resource' | 'focus'
        >,
        _xterm: Pick<IXtermTerminal, 'getFont' | 'shellIntegration'> & { raw: Terminal },
        @ICommandService private readonly _commandService: ICommandService,
        @IConfigurationService
        private readonly _configurationService: IConfigurationService,
        @IContextKeyService private readonly _contextKeyService: IContextKeyService
    ) {
        super();
        this._hasShellIntegration = _xterm.shellIntegration.status === ShellIntegrationStatus.VSCode;
    }
    provideContent(): string {
        const content = [
            localize(
                'focusAccessibleTerminalView',
                'The Focus Accessible Terminal View command<keybinding:{0}> enables screen readers to read terminal contents.',
                TerminalAccessibilityCommandId.FocusAccessibleBuffer
            ),
            localize(
                'preserveCursor',
                'Customize the behavior of the cursor when toggling between the terminal and accessible view with `terminal.integrated.accessibleViewPreserveCursorPosition.`'
            ),
            localize(
                'openDetectedLink',
                'The Open Detected Link command<keybinding:{0}> enables screen readers to easily open links found in the terminal.',
                TerminalLinksCommandId.OpenDetectedLink
            ),
            localize(
                'newWithProfile',
                'The Create New Terminal (With Profile) command<keybinding:{0}> allows for easy terminal creation using a specific profile.',
                TerminalCommandId.NewWithProfile
            ),
            localize(
                'focusAfterRun',
                'Configure what gets focused after running selected text in the terminal with `{0}`.',
                TerminalSettingId.FocusAfterRun
            ),
            this._configurationService.getValue(AppearanceCustomizationSettings.ENABLED) !== true
                ? localize(
                      'iconPicker',
                      'Change Icon opens a searchable icon grid. Enter a name or search term to filter, then press Down Arrow to enter the grid. Arrow keys move between icons, Home and End move to the first and last icon, and Up Arrow from the top row returns to search. Tab and Shift+Tab move between search, the Reset to Default action after it, and the grid. Press Enter to choose an icon or reset the default terminal icon without changing its color. Escape cancels without changing the icon.'
                  )
                : localize(
                      'customizeCombined',
                      "A terminal tab's VS Code context menu has an Appearance item. Right Arrow or Enter on it opens a Color row and an Icon row beside the menu; Up and Down Arrow move between the rows and Left and Right Arrow within a row. Choices apply immediately. Each row ends with Reset to Default, which clears only that property, and the Icon row with More Icons, which shows a searchable icon grid. Escape returns to the menu. Use Rename... on a focused tab<keybinding:{0}> to change the name. Native menu items and the Terminal: Change Color and Terminal: Change Icon commands open the same choices on their own, and Escape closes them.",
                      TerminalCommandId.RenameActiveTab
                  )
        ];

        if (
            !this._configurationService.getValue(TerminalAccessibilitySettingId.AccessibleViewFocusOnCommandExecution)
        ) {
            content.push(
                localize(
                    'focusViewOnExecution',
                    'Enable `terminal.integrated.accessibleViewFocusOnCommandExecution` to automatically focus the terminal accessible view when a command is executed in the terminal.'
                )
            );
        }

        if (this._configurationService.getValue(TerminalSuggestSettingId.Enabled)) {
            content.push(
                localize(
                    'suggestTrigger',
                    'The terminal request completions command can be invoked manually<keybinding:{0}>, but also appears while typing.',
                    TerminalSuggestCommandId.TriggerSuggest
                )
            );
            content.push(localize('suggest', 'When the terminal suggest widget is focused:'));
            content.push(
                localize(
                    'suggestCommands',
                    '- Accept the suggestion<keybinding:{0}> and configure suggest settings<keybinding:{1}>.',
                    TerminalSuggestCommandId.AcceptSelectedSuggestion,
                    TerminalSuggestCommandId.ConfigureSettings
                )
            );
            content.push(
                localize(
                    'suggestCommandsMore',
                    '- Toggle between the widget and terminal<keybinding:{0}> and toggle details focus<keybinding:{1}> to learn more about the suggestion.',
                    TerminalSuggestCommandId.ToggleDetails,
                    TerminalSuggestCommandId.ToggleDetailsFocus
                )
            );
            content.push(
                localize(
                    'suggestLearnMore',
                    '- Learn more about the suggestion<keybinding:{0}>.',
                    TerminalSuggestCommandId.LearnMore
                )
            );
            content.push(
                localize(
                    'suggestConfigure',
                    '-Configure suggest settings<keybinding:{0}> ',
                    TerminalSuggestCommandId.ConfigureSettings
                )
            );
        }

        if (this._instance.shellType === WindowsShellType.CommandPrompt) {
            content.push(
                localize(
                    'commandPromptMigration',
                    'Consider using powershell instead of command prompt for an improved experience'
                )
            );
        }

        if (this._hasShellIntegration) {
            content.push(
                localize(
                    'shellIntegration',
                    'The terminal has a feature called shell integration that offers an enhanced experience and provides useful commands for screen readers such as:'
                )
            );
            content.push(
                '- ' +
                    localize(
                        'goToNextCommand',
                        'Go to Next Command<keybinding:{0}> in the accessible view',
                        TerminalAccessibilityCommandId.AccessibleBufferGoToNextCommand
                    )
            );
            content.push(
                '- ' +
                    localize(
                        'goToPreviousCommand',
                        'Go to Previous Command<keybinding:{0}> in the accessible view',
                        TerminalAccessibilityCommandId.AccessibleBufferGoToPreviousCommand
                    )
            );
            content.push(
                '- ' + localize('goToSymbol', 'Go to Symbol<keybinding:{0}>', AccessibilityCommandId.GoToSymbol)
            );
            content.push(
                '- ' +
                    localize(
                        'runRecentCommand',
                        'Run Recent Command<keybinding:{0}>',
                        TerminalHistoryCommandId.RunRecentCommand
                    )
            );
            content.push(
                '- ' +
                    localize(
                        'goToRecentDirectory',
                        'Go to Recent Directory<keybinding:{0}>',
                        TerminalHistoryCommandId.GoToRecentDirectory
                    )
            );
        } else {
            content.push(
                localize(
                    'noShellIntegration',
                    'Shell integration is not enabled. Some accessibility features may not be available.'
                )
            );
        }

        return content.join('\n');
    }
}

import '@/ui/features/terminalContrib/inlineHint/media/terminalInitialHint.css';
import * as dom from '@/base/browser/dom.js';
import { IContentActionHandler, renderFormattedText } from '@/base/browser/formattedTextRenderer.js';
import { StandardMouseEvent } from '@/base/browser/mouseEvent.js';
import { onUnexpectedError } from '@/base/common/errors.js';
import { Disposable } from '@/base/common/lifecycle.js';
import { OS } from '@/base/common/platform.js';
import { localize } from '@/nls.js';
import { ICommandService } from '@/platform/commands/common/commands.js';
import { IConfigurationService } from '@/platform/configuration/common/configuration.js';
import { IContextMenuService } from '@/platform/contextview/browser/contextView.js';
import { IKeybindingService } from '@/platform/keybinding/common/keybinding.js';
import { status } from '@/ui/base/aria/aria.js';
import { KeybindingLabel } from '@/ui/base/keybindingLabel/keybindingLabel.js';
import { AccessibilityVerbositySettingId } from '@/workbench/contrib/accessibility/browser/accessibilityConfiguration.js';
import { TerminalInitialHintSettingId } from '@/workbench/contrib/terminalContrib/inlineHint/common/terminalInitialHintConfiguration.js';
import { TerminalSuggestCommandId } from '@/workbench/contrib/terminalContrib/suggest/common/terminal.suggest.js';
import { TerminalSuggestSettingId } from '@/workbench/contrib/terminalContrib/suggest/common/terminalSuggestConfiguration.js';

const $ = dom.$;

export class TerminalInitialHintWidget extends Disposable {
    readonly domNode?: HTMLElement;
    private readonly _ariaLabel?: string;

    constructor(
        dismiss: () => void,
        @ICommandService commandService: ICommandService,
        @IConfigurationService private readonly _configurationService: IConfigurationService,
        @IContextMenuService contextMenuService: IContextMenuService,
        @IKeybindingService keybindingService: IKeybindingService
    ) {
        super();
        if (!this._configurationService.getValue(TerminalSuggestSettingId.Enabled)) {
            return;
        }
        const binding = keybindingService.lookupKeybinding(TerminalSuggestCommandId.TriggerSuggest);
        const label = binding?.getLabel();
        if (!binding || !label) {
            return;
        }

        const hint = $('.terminal-initial-hint');
        this.domNode = hint;
        hint.style.paddingLeft = '4px';
        const shortcut = binding.getAriaLabel() || label;
        const suggestion = localize('showSuggestHint', 'Show suggestions {0}. ', shortcut);
        const [before, after] = suggestion.split(shortcut);
        const link = $('a', { href: '#', 'aria-label': suggestion }, before);
        const key = this._register(new KeybindingLabel(link, OS));
        key.set(binding);
        key.element.style.width = 'min-content';
        key.element.style.display = 'inline';
        link.appendChild($('span.terminal-initial-hint-prose', undefined, after));
        this._register(
            dom.addDisposableListener(link, dom.EventType.CLICK, (event) => {
                event.preventDefault();
                commandService.executeCommand(TerminalSuggestCommandId.TriggerSuggest).catch(onUnexpectedError);
            })
        );
        hint.append(link, $('span.terminal-initial-hint-separator'));

        const disable = () => this._configurationService.updateValue(TerminalInitialHintSettingId.Enabled, false);
        const actionHandler: IContentActionHandler = {
            disposables: this._store,
            callback: () => disable().catch(onUnexpectedError)
        };
        const dismissText = renderFormattedText(
            localize(
                { key: 'hintTextDismiss', comment: ['Preserve double-square brackets and their order'] },
                "[[don't show]] this again."
            ),
            { actionHandler }
        );
        dismissText.classList.add('detail', 'terminal-initial-hint-prose');
        const compact = renderFormattedText(
            localize(
                { key: 'hintTextDismissCompact', comment: ['Preserve double-square brackets and their order'] },
                "[[Don't show this again]]"
            ),
            { actionHandler }
        );
        compact.classList.add('detail', 'terminal-initial-hint-compact');
        hint.append(
            $(
                'span.terminal-initial-hint-prose',
                undefined,
                localize('hintTextDismissProse', ' Start typing to dismiss or ')
            ),
            dismissText,
            compact
        );

        this._ariaLabel =
            suggestion +
            localize('hintTextDismissAriaLabel', "Start typing to dismiss or don't show this again.") +
            localize(
                'disableHint',
                ' Toggle {0} in settings to disable this hint.',
                TerminalInitialHintSettingId.Enabled
            );
        this._register(dom.addDisposableListener(hint, dom.EventType.CLICK, dismiss));
        this._register(
            dom.addDisposableListener(hint, dom.EventType.CONTEXT_MENU, (event) => {
                const label = localize('disableInitialHint', 'Disable Initial Hint');
                contextMenuService.showContextMenu({
                    getAnchor: () => new StandardMouseEvent(dom.getActiveWindow(), event),
                    getActions: () => [
                        {
                            id: 'workench.action.disableTerminalInitialHint',
                            label,
                            tooltip: label,
                            enabled: true,
                            class: undefined,
                            run: disable
                        }
                    ]
                });
            })
        );
    }

    announce(): void {
        if (this._ariaLabel && this._configurationService.getValue(AccessibilityVerbositySettingId.Terminal)) {
            status(this._ariaLabel);
        }
    }

    override dispose(): void {
        this.domNode?.remove();
        super.dispose();
    }
}

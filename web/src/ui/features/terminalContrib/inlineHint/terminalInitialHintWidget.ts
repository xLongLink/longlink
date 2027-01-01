import '@/ui/features/terminalContrib/inlineHint/media/terminalInitialHint.css';
import * as dom from '@/vs/base/browser/dom.js';
import { IContentActionHandler, renderFormattedText } from '@/vs/base/browser/formattedTextRenderer.js';
import { StandardMouseEvent } from '@/vs/base/browser/mouseEvent.js';
import { status } from '@/ui/base/aria/aria.js';
import { KeybindingLabel } from '@/ui/base/keybindingLabel/keybindingLabel.js';
import { onUnexpectedError } from '@/vs/base/common/errors.js';
import { Disposable, DisposableStore } from '@/vs/base/common/lifecycle.js';
import { OS } from '@/vs/base/common/platform.js';
import { localize } from '@/vs/nls.js';
import { ICommandService } from '@/vs/platform/commands/common/commands.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { IContextMenuService } from '@/vs/platform/contextview/browser/contextView.js';
import { IKeybindingService } from '@/vs/platform/keybinding/common/keybinding.js';
import { AccessibilityVerbositySettingId } from '@/vs/workbench/contrib/accessibility/browser/accessibilityConfiguration.js';
import { ITerminalInstance } from '@/vs/workbench/contrib/terminal/browser/terminal.js';
import { TerminalInitialHintSettingId } from '@/vs/workbench/contrib/terminalContrib/inlineHint/common/terminalInitialHintConfiguration.js';
import { TerminalSuggestCommandId } from '@/vs/workbench/contrib/terminalContrib/suggest/common/terminal.suggest.js';
import { TerminalSuggestSettingId } from '@/vs/workbench/contrib/terminalContrib/suggest/common/terminalSuggestConfiguration.js';

const $ = dom.$;

export class TerminalInitialHintWidget extends Disposable {
    private _domNode: HTMLElement | undefined;
    private readonly _toDispose: DisposableStore = this._register(new DisposableStore());
    private _isVisible = false;
    private _ariaLabel: string = '';

    constructor(
        private readonly _instance: ITerminalInstance,
        @ICommandService private readonly _commandService: ICommandService,
        @IConfigurationService
        private readonly _configurationService: IConfigurationService,
        @IContextMenuService
        private readonly _contextMenuService: IContextMenuService,
        @IKeybindingService private readonly _keybindingService: IKeybindingService
    ) {
        super();
        this._toDispose.add(
            _instance.onDidFocus(() => {
                if (
                    this._instance.hasFocus &&
                    this._isVisible &&
                    this._ariaLabel &&
                    this._configurationService.getValue(AccessibilityVerbositySettingId.TerminalInlineChat)
                ) {
                    status(this._ariaLabel);
                }
            })
        );
        this._toDispose.add(
            this._configurationService.onDidChangeConfiguration((e) => {
                if (
                    e.affectsConfiguration(TerminalInitialHintSettingId.Enabled) &&
                    !this._configurationService.getValue(TerminalInitialHintSettingId.Enabled)
                ) {
                    this.dispose();
                }
            })
        );
    }

    /**
     * Creates wrapped hint elements with click listeners for responsive hint layouts.
     * Returns a before link and an after prose span containing a link.
     */
    private _createWrappedHintElements(
        text: string,
        keybindingLabel: string,
        clickHandler: () => void
    ): { before: HTMLAnchorElement; after: HTMLSpanElement } {
        const [beforeText, afterText] = text.split(keybindingLabel);
        const before = $<HTMLAnchorElement>('a', undefined, beforeText);
        this._toDispose.add(dom.addDisposableListener(before, dom.EventType.CLICK, clickHandler));
        const after = $<HTMLSpanElement>('span.terminal-initial-hint-prose', undefined);
        const afterLink = $('a', undefined, afterText);
        this._toDispose.add(dom.addDisposableListener(afterLink, dom.EventType.CLICK, clickHandler));
        after.appendChild(afterLink);
        return { before, after };
    }

    private _getHintContent() {
        const ariaLabelParts: string[] = [];

        const handleDontShowClick = () => {
            this._configurationService
                .updateValue(TerminalInitialHintSettingId.Enabled, false)
                ?.catch(onUnexpectedError);
        };

        const dontShowHintHandler: IContentActionHandler = {
            disposables: this._toDispose,
            callback: (index, _event) => {
                switch (index) {
                    case '0':
                        handleDontShowClick();
                        break;
                }
            }
        };

        const hintElement = $('div.terminal-initial-hint');
        hintElement.style.display = 'block';

        const suggestEnabled = this._configurationService.getValue<boolean>(TerminalSuggestSettingId.Enabled);
        const suggestKeybinding = suggestEnabled
            ? this._keybindingService.lookupKeybinding(TerminalSuggestCommandId.TriggerSuggest)
            : undefined;
        const suggestKeybindingLabel = suggestKeybinding?.getLabel();
        if (suggestKeybinding && suggestKeybindingLabel) {
            const suggestActionPart = localize('showSuggestHint', 'Show suggestions {0}. ', suggestKeybindingLabel);

            const handleSuggestClick = () => {
                this._commandService.executeCommand(TerminalSuggestCommandId.TriggerSuggest)?.catch(onUnexpectedError);
            };

            const { before: suggestBefore, after: suggestAfter } = this._createWrappedHintElements(
                suggestActionPart,
                suggestKeybindingLabel,
                handleSuggestClick
            );

            hintElement.appendChild(suggestBefore);

            const suggestLabel = this._toDispose.add(new KeybindingLabel(hintElement, OS));
            suggestLabel.set(suggestKeybinding);
            suggestLabel.element.style.width = 'min-content';
            suggestLabel.element.style.display = 'inline';
            suggestLabel.element.style.cursor = 'pointer';
            this._toDispose.add(
                dom.addDisposableListener(suggestLabel.element, dom.EventType.CLICK, handleSuggestClick)
            );

            hintElement.appendChild(suggestAfter);
            // Layout-only separator; visibility and spacing are controlled via CSS (including responsive breakpoints).
            hintElement.appendChild($('span.terminal-initial-hint-separator'));

            ariaLabelParts.push(suggestActionPart);
        }

        // Don't show the hint if there's nothing to hint about
        if (ariaLabelParts.length === 0) {
            return undefined;
        }

        // Dismiss hint - normal mode version
        const typeToDismiss = localize(
            { key: 'hintTextDismiss', comment: ['Preserve double-square brackets and their order'] },
            "[[don't show]] this again."
        );
        const typeToDismissRendered = renderFormattedText(typeToDismiss, { actionHandler: dontShowHintHandler });
        typeToDismissRendered.classList.add('detail', 'terminal-initial-hint-prose');

        const proseBefore = $(
            'span.terminal-initial-hint-prose',
            undefined,
            localize('hintTextDismissProse', ' Start typing to dismiss or ')
        );
        hintElement.appendChild(proseBefore);
        hintElement.appendChild(typeToDismissRendered);

        // Dismiss hint - compact mode version
        const typeToDismissCompact = localize(
            { key: 'hintTextDismissCompact', comment: ['Preserve double-square brackets and their order'] },
            "[[Don't show this again]]"
        );
        const typeToDismissCompactRendered = renderFormattedText(typeToDismissCompact, {
            actionHandler: dontShowHintHandler
        });
        typeToDismissCompactRendered.classList.add('detail', 'terminal-initial-hint-compact');
        hintElement.appendChild(typeToDismissCompactRendered);
        ariaLabelParts.push(localize('hintTextDismissAriaLabel', "Start typing to dismiss or don't show this again."));

        return { ariaLabel: ariaLabelParts.join(' '), hintElement };
    }

    getDomNode(): HTMLElement | undefined {
        if (!this._domNode) {
            const result = this._getHintContent();
            if (!result) {
                return undefined;
            }
            const { hintElement, ariaLabel } = result;

            this._domNode = $('.terminal-initial-hint');
            this._domNode.style.paddingLeft = '4px';

            this._domNode.append(hintElement);
            this._ariaLabel = ariaLabel.concat(
                localize(
                    'disableHint',
                    ' Toggle {0} in settings to disable this hint.',
                    AccessibilityVerbositySettingId.TerminalInlineChat
                )
            );

            this._toDispose.add(
                dom.addDisposableListener(this._domNode, 'click', () => {
                    this._domNode?.remove();
                    this._domNode = undefined;
                })
            );

            this._toDispose.add(
                dom.addDisposableListener(this._domNode, dom.EventType.CONTEXT_MENU, (e) => {
                    this._contextMenuService.showContextMenu({
                        getAnchor: () => {
                            return new StandardMouseEvent(dom.getActiveWindow(), e);
                        },
                        getActions: () => {
                            return [
                                {
                                    id: 'workench.action.disableTerminalInitialHint',
                                    label: localize('disableInitialHint', 'Disable Initial Hint'),
                                    tooltip: localize('disableInitialHint', 'Disable Initial Hint'),
                                    enabled: true,
                                    class: undefined,
                                    run: () =>
                                        this._configurationService.updateValue(
                                            TerminalInitialHintSettingId.Enabled,
                                            false
                                        )
                                }
                            ];
                        }
                    });
                })
            );
        }
        return this._domNode;
    }

    override dispose(): void {
        this._domNode?.remove();
        super.dispose();
    }
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '@vswork/core/browser/dom.js';
import { StandardMouseEvent } from '@vswork/core/browser/mouseEvent.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import { MutableDisposable } from '@vswork/core/common/lifecycle.js';
import { IAccessibilityService } from '@vswork/platform/accessibility/common/accessibility.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKey, IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IContextMenuService, IContextViewService } from '@vswork/platform/contextview/browser/contextView.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import type { ISearchOptions } from '@xterm/addon-search';

import { createTextInputActions } from '@/vs/workbench/browser/actions/textInputActions.js';
import { SimpleFindWidget } from '@/vs/workbench/contrib/codeEditor/browser/find/simpleFindWidget.js';
import {
    IDetachedTerminalInstance,
    ITerminalInstance,
    IXtermTerminal,
    XtermTerminalConstants
} from '@/vs/workbench/contrib/terminal/browser/terminal.js';
import { TerminalContextKeys } from '@/vs/workbench/contrib/terminal/common/terminalContextKey.js';
import { TerminalClipboardContribution } from '@/vs/workbench/contrib/terminalContrib/clipboard/browser/terminal.clipboard.contribution.js';
import { TerminalFindCommandId } from '@/vs/workbench/contrib/terminalContrib/find/common/terminal.find.js';

const TERMINAL_FIND_WIDGET_INITIAL_WIDTH = 419;

export class TerminalFindWidget extends SimpleFindWidget {
    private _findInputFocused: IContextKey<boolean>;
    private _findWidgetFocused: IContextKey<boolean>;
    private _findWidgetVisible: IContextKey<boolean>;

    private _overrideCopyOnSelectionDisposable = this._register(new MutableDisposable());
    private _selectionDisposable = this._register(new MutableDisposable());

    constructor(
        private _instance: ITerminalInstance | IDetachedTerminalInstance,
        @IClipboardService clipboardService: IClipboardService,
        @IConfigurationService configurationService: IConfigurationService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IContextMenuService contextMenuService: IContextMenuService,
        @IContextViewService contextViewService: IContextViewService,
        @IHoverService hoverService: IHoverService,
        @IKeybindingService keybindingService: IKeybindingService,
        @IThemeService themeService: IThemeService,
        @ILogService logService: ILogService,
        @IAccessibilityService accessibilityService: IAccessibilityService
    ) {
        super(
            {
                showCommonFindToggles: true,
                checkImeCompletionState: true,
                showResultCount: true,
                initialWidth: TERMINAL_FIND_WIDGET_INITIAL_WIDTH,
                enableSash: true,
                appendCaseSensitiveActionId: TerminalFindCommandId.ToggleFindCaseSensitive,
                appendRegexActionId: TerminalFindCommandId.ToggleFindRegex,
                appendWholeWordsActionId: TerminalFindCommandId.ToggleFindWholeWord,
                previousMatchActionId: TerminalFindCommandId.FindPrevious,
                nextMatchActionId: TerminalFindCommandId.FindNext,
                closeWidgetActionId: TerminalFindCommandId.FindHide,
                type: 'Terminal',
                matchesLimit: XtermTerminalConstants.SearchHighlightLimit
            },
            contextViewService,
            contextKeyService,
            hoverService,
            keybindingService,
            configurationService,
            accessibilityService
        );

        this._register(
            this.state.onFindReplaceStateChange(() => {
                this.show();
            })
        );
        this._findInputFocused = TerminalContextKeys.findInputFocus.bindTo(contextKeyService);
        this._findWidgetFocused = TerminalContextKeys.findFocus.bindTo(contextKeyService);
        this._findWidgetVisible = TerminalContextKeys.findVisible.bindTo(contextKeyService);
        const innerDom = this.getDomNode().firstChild;
        if (innerDom) {
            this._register(
                dom.addDisposableListener(innerDom, 'mousedown', (event) => {
                    event.stopPropagation();
                })
            );
            this._register(
                dom.addDisposableListener(innerDom, 'contextmenu', (event) => {
                    event.stopPropagation();
                })
            );
        }
        const findInputDomNode = this.getFindInputDomNode();
        this._register(
            dom.addDisposableListener(findInputDomNode, 'contextmenu', (event) => {
                const targetWindow = dom.getWindow(findInputDomNode);
                const standardEvent = new StandardMouseEvent(targetWindow, event);
                const actions = createTextInputActions(clipboardService, logService);

                contextMenuService.showContextMenu({
                    getAnchor: () => standardEvent,
                    getActions: () => actions,
                    getActionsContext: () => event.target
                });
                event.stopPropagation();
            })
        );
        this._register(
            themeService.onDidColorThemeChange(() => {
                if (this.isVisible()) {
                    this.find(true, true);
                }
            })
        );
        this._register(
            configurationService.onDidChangeConfiguration((e) => {
                if (e.affectsConfiguration('workbench.colorCustomizations') && this.isVisible()) {
                    this.find(true, true);
                }
            })
        );

        this._setupSearchEventListeners();
        this.updateResultCount()?.catch(onUnexpectedError);
    }

    private _setupSearchEventListeners(): void {
        const xterm = this._instance.xterm;
        if (!xterm) {
            return;
        }

        // Disable copy-on-selection during search to prevent search result from overriding clipboard
        this._register(
            xterm.onBeforeSearch(() => {
                this._overrideCopyOnSelectionDisposable.clear();
                this._overrideCopyOnSelectionDisposable.value = TerminalClipboardContribution.get(
                    this._instance
                )?.overrideCopyOnSelection(false);
            })
        );

        // Re-enable copy-on-selection after search completes
        this._register(
            xterm.onAfterSearch(() => {
                this._overrideCopyOnSelectionDisposable.clear();
            })
        );
    }

    find(previous: boolean, update?: boolean) {
        const xterm = this._instance.xterm;
        if (!xterm) {
            return;
        }
        if (previous) {
            this._findPreviousWithEvent(xterm, this.inputValue, {
                regex: this._getRegexValue(),
                wholeWord: this._getWholeWordValue(),
                caseSensitive: this._getCaseSensitiveValue(),
                incremental: update
            })?.catch(onUnexpectedError);
        } else {
            this._findNextWithEvent(xterm, this.inputValue, {
                regex: this._getRegexValue(),
                wholeWord: this._getWholeWordValue(),
                caseSensitive: this._getCaseSensitiveValue()
            })?.catch(onUnexpectedError);
        }
    }

    override reveal(): void {
        const initialInput =
            this._instance.hasSelection() && !this._instance.selection!.includes('\n')
                ? this._instance.selection
                : undefined;
        const inputValue = initialInput ?? this.inputValue;
        const xterm = this._instance.xterm;
        if (xterm && inputValue && inputValue !== '') {
            // trigger highlight all matches
            this._findPreviousWithEvent(xterm, inputValue, {
                incremental: true,
                regex: this._getRegexValue(),
                wholeWord: this._getWholeWordValue(),
                caseSensitive: this._getCaseSensitiveValue()
            })
                .then((foundMatch) => {
                    this.updateButtons(foundMatch);
                    this._register(Event.once(xterm.onDidChangeSelection)(() => xterm.clearActiveSearchDecoration()));
                })
                .catch(onUnexpectedError);
        }
        this.updateButtons(false);

        super.reveal(inputValue);
        this._findWidgetVisible.set(true);
    }

    override show() {
        const initialInput =
            this._instance.hasSelection() && !this._instance.selection!.includes('\n')
                ? this._instance.selection
                : undefined;
        super.show(initialInput);
        this._findWidgetVisible.set(true);
    }

    override hide() {
        super.hide();
        this._overrideCopyOnSelectionDisposable.clear();
        this._findWidgetVisible.reset();
        this._instance.focus(true);
        this._instance.xterm?.clearSearchDecorations();
    }

    protected _getResultCount(): Promise<{ resultIndex: number; resultCount: number } | undefined> {
        return Promise.resolve(this._instance.xterm?.findResult);
    }

    protected _onInputChanged() {
        // Ignore input changes for now
        const xterm = this._instance.xterm;
        if (xterm) {
            this._findPreviousWithEvent(xterm, this.inputValue, {
                regex: this._getRegexValue(),
                wholeWord: this._getWholeWordValue(),
                caseSensitive: this._getCaseSensitiveValue(),
                incremental: true
            })
                .then((foundMatch) => {
                    this.updateButtons(foundMatch);
                })
                .catch(onUnexpectedError);
        }
        return false;
    }

    protected _onFocusTrackerFocus() {
        this._overrideCopyOnSelectionDisposable.clear();
        this._overrideCopyOnSelectionDisposable.value = TerminalClipboardContribution.get(
            this._instance
        )?.overrideCopyOnSelection(false);
        this._findWidgetFocused.set(true);
    }

    protected _onFocusTrackerBlur() {
        this._overrideCopyOnSelectionDisposable.clear();
        this._instance.xterm?.clearActiveSearchDecoration();
        this._findWidgetFocused.reset();
    }

    protected _onFindInputFocusTrackerFocus() {
        this._findInputFocused.set(true);
    }

    protected _onFindInputFocusTrackerBlur() {
        this._findInputFocused.reset();
    }

    findFirst() {
        const instance = this._instance;
        if (instance.hasSelection()) {
            instance.clearSelection();
        }
        const xterm = instance.xterm;
        if (xterm) {
            this._findPreviousWithEvent(xterm, this.inputValue, {
                regex: this._getRegexValue(),
                wholeWord: this._getWholeWordValue(),
                caseSensitive: this._getCaseSensitiveValue()
            })?.catch(onUnexpectedError);
        }
    }

    private _registerSelectionChangeListener(xterm: IXtermTerminal): void {
        this._selectionDisposable.value = Event.once(xterm.onDidChangeSelection)(() =>
            xterm.clearActiveSearchDecoration()
        );
    }

    private async _findNextWithEvent(xterm: IXtermTerminal, term: string, options: ISearchOptions): Promise<boolean> {
        const foundMatch = await xterm.findNext(term, options);
        this._registerSelectionChangeListener(xterm);
        return foundMatch;
    }

    private async _findPreviousWithEvent(
        xterm: IXtermTerminal,
        term: string,
        options: ISearchOptions
    ): Promise<boolean> {
        const foundMatch = await xterm.findPrevious(term, options);
        this._registerSelectionChangeListener(xterm);
        return foundMatch;
    }
}

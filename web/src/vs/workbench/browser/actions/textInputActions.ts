/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    addDisposableListener,
    EventHelper,
    getActiveDocument,
    getWindow,
    isHTMLInputElement,
    isHTMLTextAreaElement
} from '@vswork/core/browser/dom.js';
import { StandardMouseEvent } from '@vswork/core/browser/mouseEvent.js';
import { IAction, Separator, toAction } from '@vswork/core/common/actions.js';
import { Event as BaseEvent } from '@vswork/core/common/event.js';
import { Lazy } from '@vswork/core/common/lazy.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { localize } from '@vswork/core/nls.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { ILogService } from '@vswork/platform/log/common/log.js';

import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { IWorkbenchLayoutService } from '@/vs/workbench/services/layout/browser/layoutService.js';

export function createTextInputActions(clipboardService: IClipboardService, logService: ILogService): IAction[] {
    return [
        toAction({ id: 'undo', label: localize('undo', 'Undo'), run: () => getActiveDocument().execCommand('undo') }),
        toAction({ id: 'redo', label: localize('redo', 'Redo'), run: () => getActiveDocument().execCommand('redo') }),
        new Separator(),
        toAction({
            id: 'editor.action.clipboardCutAction',
            label: localize('cut', 'Cut'),
            run: () => {
                logService.trace('TextInputActionsProvider#cut');
                getActiveDocument().execCommand('cut');
            }
        }),
        toAction({
            id: 'editor.action.clipboardCopyAction',
            label: localize('copy', 'Copy'),
            run: () => {
                logService.trace('TextInputActionsProvider#copy');
                getActiveDocument().execCommand('copy');
            }
        }),
        toAction({
            id: 'editor.action.clipboardPasteAction',
            label: localize('paste', 'Paste'),
            run: async (element: unknown) => {
                logService.trace('TextInputActionsProvider#paste');
                let clipboardText: string;
                try {
                    clipboardText = await clipboardService.readText();
                } catch (error) {
                    logService.trace('TextInputActionsProvider#paste: reading the clipboard failed', error);
                    return;
                }
                if (!clipboardText) {
                    return; // nothing to paste, or the clipboard could not be read
                }
                if (isHTMLTextAreaElement(element) || isHTMLInputElement(element)) {
                    const selectionStart = element.selectionStart || 0;
                    const selectionEnd = element.selectionEnd || 0;

                    element.value = `${element.value.substring(0, selectionStart)}${clipboardText}${element.value.substring(selectionEnd, element.value.length)}`;
                    element.selectionStart = selectionStart + clipboardText.length;
                    element.selectionEnd = element.selectionStart;
                    element.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
                }
            }
        }),
        new Separator(),
        toAction({
            id: 'editor.action.selectAll',
            label: localize('selectAll', 'Select All'),
            run: () => getActiveDocument().execCommand('selectAll')
        })
    ];
}

export class TextInputActionsProvider extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.textInputActionsProvider';

    private readonly textInputActions = new Lazy<IAction[]>(() =>
        createTextInputActions(this.clipboardService, this.logService)
    );

    constructor(
        @IWorkbenchLayoutService
        private readonly layoutService: IWorkbenchLayoutService,
        @IContextMenuService
        private readonly contextMenuService: IContextMenuService,
        @IClipboardService private readonly clipboardService: IClipboardService,
        @ILogService private readonly logService: ILogService
    ) {
        super();

        this.registerListeners();
    }

    private registerListeners(): void {
        // Context menu support in input/textarea
        this._register(
            BaseEvent.runAndSubscribe(
                this.layoutService.onDidAddContainer,
                ({ container, disposables }) => {
                    disposables.add(
                        addDisposableListener(container, 'contextmenu', (e) =>
                            this.onContextMenu(getWindow(container), e)
                        )
                    );
                },
                { container: this.layoutService.mainContainer, disposables: this._store }
            )
        );
    }

    private onContextMenu(targetWindow: Window, e: MouseEvent): void {
        if (e.defaultPrevented) {
            return; // make sure to not show these actions by accident if component indicated to prevent
        }

        const target = e.target;
        if (!isHTMLTextAreaElement(target) && !isHTMLInputElement(target)) {
            return; // only for inputs or textareas
        }

        EventHelper.stop(e, true);

        const event = new StandardMouseEvent(targetWindow, e);

        this.contextMenuService.showContextMenu({
            getAnchor: () => event,
            getActions: () => this.textInputActions.value,
            getActionsContext: () => target,
            // Host the menu next to the input so that focus stays inside the input's
            // owner (for example the quick input) while the menu is open
            domForShadowRoot: target.parentElement ?? undefined,
            hostAsPopover: true
        });
    }
}

registerWorkbenchContribution2(
    TextInputActionsProvider.ID,
    TextInputActionsProvider,
    WorkbenchPhase.BlockRestore // Block to allow right-click into input fields before restore finished
);

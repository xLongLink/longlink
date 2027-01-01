/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '@vswork/core/browser/dom.js';
import { StandardKeyboardEvent } from '@vswork/core/browser/keyboardEvent.js';
import { ActionBar } from '@vswork/ui/base/actionbar/actionbar.js';
import { IconSelectBox, IIconSelectBoxOptions } from '@vswork/ui/base/icons/iconSelectBox.js';
import { toAction } from '@vswork/core/common/actions.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { codiconSearchTerms } from '@vswork/core/common/codiconsMetadata.js';
import { getCodiconFontCharacters } from '@vswork/core/common/codiconsUtil.js';
import { Emitter } from '@vswork/core/common/event.js';
import { KeyCode } from '@vswork/core/common/keyCodes.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { localize } from '@vswork/core/nls.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { IContextKey, IContextKeyService, RawContextKey } from '@vswork/platform/contextkey/common/contextkey.js';
import { getIconRegistry } from '@vswork/platform/theme/common/iconRegistry.js';
import '@/vs/workbench/services/userDataProfile/browser/iconSelectBox.css';

export const WorkbenchIconSelectBoxFocusContextKey = new RawContextKey<boolean>('iconSelectBoxFocus', false);
export const WorkbenchIconSelectBoxInputFocusContextKey = new RawContextKey<boolean>('iconSelectBoxInputFocus', false);
export const WorkbenchIconSelectBoxInputEmptyContextKey = new RawContextKey<boolean>('iconSelectBoxInputEmpty', true);

interface IWorkbenchIconSelectBoxOptions extends IIconSelectBoxOptions {
    readonly showResetAction?: boolean;
}

/**
 * The metadata search terms of {@link icon}'s codicon, such as its tags and category, following icon aliases to the
 * codicon they render. Pickers pass it as their `getIconSearchTerms` so icons match by meaning, not only by name.
 */
export function getCodiconSearchTerms(icon: ThemeIcon): readonly string[] | undefined {
    const characters = getCodiconFontCharacters();
    let id = icon.id;
    let codepoint = characters[id];
    if (codepoint === undefined) {
        const visited = new Set<string>();
        while (!visited.has(id)) {
            visited.add(id);
            const defaults = getIconRegistry().getIcon(id)?.defaults;
            if (!ThemeIcon.isThemeIcon(defaults)) {
                break;
            }
            id = defaults.id;
            codepoint = characters[id];
            if (codepoint !== undefined) {
                break;
            }
        }
    }
    return codepoint === undefined ? undefined : codiconSearchTerms[`\\${codepoint.toString(16)}`];
}

export class WorkbenchIconSelectBox extends IconSelectBox {
    private static focusedWidget: WorkbenchIconSelectBox | undefined;
    static getFocusedWidget(): WorkbenchIconSelectBox | undefined {
        return WorkbenchIconSelectBox.focusedWidget;
    }

    private readonly contextKeyService: IContextKeyService;
    private readonly inputFocusContextKey: IContextKey<boolean>;
    private readonly inputEmptyContextKey: IContextKey<boolean>;
    private readonly resetActionBar: ActionBar | undefined;
    private readonly onDidResetEmitter = this._register(new Emitter<void>());
    readonly onDidReset = this.onDidResetEmitter.event;
    private readonly onDidCancelEmitter = this._register(new Emitter<void>());
    readonly onDidCancel = this.onDidCancelEmitter.event;

    constructor(options: IWorkbenchIconSelectBoxOptions, @IContextKeyService contextKeyService: IContextKeyService) {
        super({ ...options, getIconSearchTerms: options.getIconSearchTerms ?? getCodiconSearchTerms });
        if (options.showResetAction && this.inputContainer) {
            this.inputContainer.classList.add('has-actions');
            const actionsContainer = dom.append(this.inputContainer, dom.$('.icon-select-actions'));
            const actionBar = (this.resetActionBar = this._register(new ActionBar(actionsContainer)));
            actionBar.push(
                toAction({
                    id: 'iconSelectBox.reset',
                    label: localize('resetIcon', 'Reset to Default'),
                    class: ThemeIcon.asClassName(Codicon.discard),
                    run: () => this.onDidResetEmitter.fire()
                }),
                { icon: true, label: false }
            );
            this._register(actionBar.onDidCancel(() => this.onDidCancelEmitter.fire()));
            this._register(
                dom.addDisposableListener(actionsContainer, dom.EventType.KEY_DOWN, (event) => {
                    const key = new StandardKeyboardEvent(event);
                    if (
                        [
                            KeyCode.UpArrow,
                            KeyCode.DownArrow,
                            KeyCode.LeftArrow,
                            KeyCode.RightArrow,
                            KeyCode.Home,
                            KeyCode.End
                        ].some((keyCode) => key.equals(keyCode))
                    ) {
                        event.stopPropagation();
                    }
                })
            );
        }
        this.contextKeyService = this._register(contextKeyService.createScoped(this.domNode));
        const widgetFocusContextKey = WorkbenchIconSelectBoxFocusContextKey.bindTo(this.contextKeyService);
        const widgetFocus = this._register(dom.trackFocus(this.domNode));
        this._register(
            widgetFocus.onDidFocus(() => {
                widgetFocusContextKey.set(true);
                WorkbenchIconSelectBox.focusedWidget = this;
            })
        );
        this._register(
            widgetFocus.onDidBlur(() => {
                widgetFocusContextKey.set(false);
                if (WorkbenchIconSelectBox.focusedWidget === this) {
                    WorkbenchIconSelectBox.focusedWidget = undefined;
                }
            })
        );
        this._register(
            toDisposable(() => {
                if (WorkbenchIconSelectBox.focusedWidget === this) {
                    WorkbenchIconSelectBox.focusedWidget = undefined;
                }
            })
        );
        this.inputFocusContextKey = WorkbenchIconSelectBoxInputFocusContextKey.bindTo(this.contextKeyService);
        this.inputEmptyContextKey = WorkbenchIconSelectBoxInputEmptyContextKey.bindTo(this.contextKeyService);
        if (this.inputBox) {
            const inputFocus = this._register(dom.trackFocus(this.inputBox.inputElement));
            this._register(inputFocus.onDidFocus(() => this.inputFocusContextKey.set(true)));
            this._register(inputFocus.onDidBlur(() => this.inputFocusContextKey.set(false)));
            this._register(
                this.inputBox.onDidChange(() => this.inputEmptyContextKey.set(this.inputBox?.value.length === 0))
            );
        }
    }

    override focus(): void {
        super.focus();
        WorkbenchIconSelectBox.focusedWidget = this;
    }

    override layout(dimension: dom.Dimension): void {
        super.layout(dimension);
        if (this.resetActionBar) {
            // The picker sizes to its content, so that the grid keeps its bottom margin
            this.domNode.style.height = 'auto';
        }
    }
}

for (const [id, handler] of [
    ['iconSelectBox.focusUp', (box: WorkbenchIconSelectBox) => box.focusPreviousRow()],
    ['iconSelectBox.focusDown', (box: WorkbenchIconSelectBox) => box.focusNextRow()],
    ['iconSelectBox.focusNext', (box: WorkbenchIconSelectBox) => box.focusNext()],
    ['iconSelectBox.focusPrevious', (box: WorkbenchIconSelectBox) => box.focusPrevious()],
    ['iconSelectBox.focusFirst', (box: WorkbenchIconSelectBox) => box.focusFirst()],
    ['iconSelectBox.focusLast', (box: WorkbenchIconSelectBox) => box.focusLast()],
    [
        'iconSelectBox.selectFocused',
        (box: WorkbenchIconSelectBox) => {
            const index = box.getFocus()[0];
            if (index !== undefined) {
                box.setSelection(index);
            }
        }
    ]
] as const) {
    CommandsRegistry.registerCommand(id, () => {
        const box = WorkbenchIconSelectBox.getFocusedWidget();
        if (box) {
            handler(box);
        }
    });
}

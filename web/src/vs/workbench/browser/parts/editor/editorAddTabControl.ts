/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, addDisposableListener, EventHelper, EventType, getWindow, isAncestor } from '@vswork/core/browser/dom.js';
import { DropdownMenuActionViewItem } from '@vswork/ui/base/dropdown/dropdownActionViewItem.js';
import { IAction, Separator, toAction } from '@vswork/core/common/actions.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Emitter } from '@vswork/core/common/event.js';
import { ResolvedKeybinding } from '@vswork/core/common/keybindings.js';
import { Disposable, DisposableStore, MutableDisposable } from '@vswork/core/common/lifecycle.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { localize } from '@vswork/core/nls.js';
import { getFlatActionBarActions } from '@vswork/platform/actions/browser/menuEntryActionViewItem.js';
import { WorkbenchToolBar } from '@vswork/platform/actions/browser/toolbar.js';
import { IMenuService, MenuId } from '@vswork/platform/actions/common/actions.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IContextMenuService, IContextViewService } from '@vswork/platform/contextview/browser/contextView.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';

import { IEditorCommandsContext } from '@/vs/workbench/common/editor.js';
import '@/vs/workbench/browser/parts/editor/media/editorAddTabControl.css';

const addTabActionId = 'editor.tabs.addTab';
const addTabMenuClassName = 'editor-add-tab-menu';

export interface IEditorAddTabControlOptions {
    /**
     * Element before which the control is inserted. Appended to the parent when omitted.
     */
    readonly before?: HTMLElement;

    /**
     * Resolves keybindings shown in the dropdown. Defaults to a lookup in the given context key service.
     */
    readonly keybindingProvider?: (action: IAction) => ResolvedKeybinding | undefined;

    /**
     * The context the entries run with, such as the group of the tabs bar, so that they act on that group rather than
     * on the active one.
     */
    readonly context?: IEditorCommandsContext;

    /**
     * Lists the entry picked last (remembered per profile) again above the entries.
     */
    readonly recentFirst?: boolean;

    /**
     * Makes the first entry the default: the menu highlights it when it opens and while the pointer is over the button,
     * and pressing the button again while the menu is open picks it, so that clicking twice without moving the pointer
     * picks it.
     */
    readonly defaultEntry?: boolean;
}

/**
 * The "Add Tab" (`+`) dropdown that lists the actions of a contributed menu.
 * The control element is in the DOM only while the menu has actions.
 */
export class EditorAddTabControl extends Disposable {
    readonly element: HTMLElement;

    private readonly _onDidChangeVisibility = this._register(new Emitter<void>());
    readonly onDidChangeVisibility = this._onDidChangeVisibility.event;

    private _visible = false;
    get visible(): boolean {
        return this._visible;
    }

    constructor(
        parent: HTMLElement,
        menuId: MenuId,
        contextKeyService: IContextKeyService,
        options: IEditorAddTabControlOptions | undefined,
        @IMenuService menuService: IMenuService,
        @IContextMenuService contextMenuService: IContextMenuService,
        @IKeybindingService keybindingService: IKeybindingService,
        @IInstantiationService instantiationService: IInstantiationService,
        @ITelemetryService telemetryService: ITelemetryService,
        @IStorageService storageService: IStorageService,
        @IContextViewService contextViewService: IContextViewService
    ) {
        super();

        this.element = $('.tabs-bar-add-tab');

        const recentEntryStorageKey = `editor.addTabMenu.recentEntry.${menuId.id}`;
        const recentDescription = localize('addTabRecentlyUsed', 'recently used');
        let recentAction: IAction | undefined;
        const menu = this._register(menuService.createMenu(menuId, contextKeyService));
        const getActions = () => {
            const actions = getFlatActionBarActions(menu.getActions({ shouldForwardArgs: true }));
            const recentEntry = options?.recentFirst
                ? storageService.get(recentEntryStorageKey, StorageScope.PROFILE)
                : undefined;
            recentAction = recentEntry ? actions.find((action) => action.id === recentEntry) : undefined;
            // The recent entry moves to the top
            return recentAction ? [recentAction, ...actions.filter((action) => action !== recentAction)] : actions;
        };
        const addTabAction = toAction({
            id: addTabActionId,
            label: localize('addTab', 'Add Tab'),
            class: ThemeIcon.asClassName(Codicon.add),
            run: () => {}
        });
        const dropdown = this._register(
            new DropdownMenuActionViewItem(addTabAction, { getActions }, contextMenuService, {
                classNames: ThemeIcon.asClassNameArray(Codicon.add),
                keybindingProvider:
                    options?.keybindingProvider ??
                    ((action) => keybindingService.lookupKeybinding(action.id, contextKeyService)),
                menuClassName: addTabMenuClassName
            })
        );
        const toolbar = this._register(
            instantiationService.createInstance(WorkbenchToolBar, this.element, {
                ariaLabel: localize('ariaLabelAddTab', 'Add Tab'),
                actionViewItemProvider: (action) => (action === addTabAction ? dropdown : undefined)
            })
        );
        toolbar.context = options?.context;
        toolbar.setActions([addTabAction]);
        this._registerMenuTelemetry(menuId, dropdown, toolbar, telemetryService);
        if (options?.recentFirst) {
            this._register(
                toolbar.actionRunner.onWillRun((e) => {
                    if (e.action.id !== addTabActionId) {
                        storageService.store(
                            recentEntryStorageKey,
                            e.action.id,
                            StorageScope.PROFILE,
                            StorageTarget.MACHINE
                        );
                    }
                })
            );
        }
        if (options?.defaultEntry) {
            this._pickDefaultEntryOnSecondPress(
                dropdown,
                toolbar,
                options.context,
                () => getActions().find((action) => !(action instanceof Separator)),
                contextViewService
            );
        }
        if (options?.defaultEntry || options?.recentFirst) {
            this._decorateMenu(dropdown, !!options.defaultEntry, () => (recentAction ? recentDescription : undefined));
        }

        const updateVisibility = () => {
            const visible = getActions().length > 0;
            if (visible === this._visible) {
                return;
            }
            this._visible = visible;
            if (visible) {
                parent.insertBefore(this.element, options?.before ?? null);
            } else {
                this.element.remove();
            }
            this._onDidChangeVisibility.fire();
        };
        updateVisibility();
        this._register(menu.onDidChange(updateVisibility));
    }

    /**
     * Whether the mouse event is over the button. Its visible button can extend beyond the control element, such as with
     * a negative margin in the Connected tab style.
     */
    private _isOverButton(e: MouseEvent): boolean {
        // The label is rendered by the toolbar
        const label = this.element.querySelector<HTMLElement>('.action-label');
        return [this.element, label].some((element) => {
            const bounds = element?.getBoundingClientRect();
            return (
                !!bounds &&
                e.clientX >= bounds.left &&
                e.clientX < bounds.right &&
                e.clientY >= bounds.top &&
                e.clientY < bounds.bottom
            );
        });
    }

    /**
     * While the menu is open, pressing the button picks the default entry rather than only closing the menu. The menu
     * blocks the mouse in the rest of the window, so the press is recognized by its position before the block sees it.
     */
    private _pickDefaultEntryOnSecondPress(
        dropdown: DropdownMenuActionViewItem,
        toolbar: WorkbenchToolBar,
        context: IEditorCommandsContext | undefined,
        getDefaultEntry: () => IAction | undefined,
        contextViewService: IContextViewService
    ): void {
        const whileMenuVisible = this._register(new MutableDisposable());
        this._register(
            dropdown.onDidChangeVisibility((visible) => {
                whileMenuVisible.value = visible
                    ? addDisposableListener(
                          getWindow(this.element),
                          EventType.MOUSE_DOWN,
                          (e) => {
                              const entry = this._isOverButton(e) && e.button === 0 ? getDefaultEntry() : undefined;
                              if (!entry) {
                                  return;
                              }
                              EventHelper.stop(e, true);
                              contextViewService.hideContextView();
                              // The toolbar has no getter for its context
                              toolbar.actionRunner.run(entry, context);
                          },
                          true
                      )
                    : undefined;
            })
        );
    }

    /**
     * Decorates the rendered menu, as the shared menu has no notion of a default entry or descriptions:
     * - the default (first) entry is highlighted while the pointer is over the button, as when the menu opens, so that
     *   Enter picks it; with the pointer elsewhere outside the menu, nothing is highlighted, as in any menu.
     * - the first entry gets the given description to the right of its label.
     * Native menus are not rendered in the DOM and stay undecorated.
     */
    private _decorateMenu(
        dropdown: DropdownMenuActionViewItem,
        highlightDefaultEntry: boolean,
        getFirstEntryDescription: () => string | undefined
    ): void {
        const targetWindow = getWindow(this.element);
        const whileMenuVisible = this._register(new MutableDisposable<DisposableStore>());
        this._register(
            dropdown.onDidChangeVisibility((visible) => {
                if (!visible) {
                    whileMenuVisible.clear();
                    return;
                }
                const store = (whileMenuVisible.value = new DisposableStore());
                let menuElement: HTMLElement | null = null;
                let mouseBlock: HTMLElement | null = null;
                let items: HTMLElement[] = [];
                const highlightDefault = (onButton: boolean) => {
                    // The menu blocks the mouse in the rest of the window with an arrow cursor; over the button, which a press
                    // still picks the default entry with, show that it can be clicked
                    if (mouseBlock) {
                        mouseBlock.style.cursor = onButton ? 'pointer' : 'initial';
                    }
                    const first = items[0];
                    const focused = items.find((item) => item.classList.contains('focused'));
                    if (onButton && first && focused !== first) {
                        // The menu focuses the entry that the pointer moves over
                        first.firstElementChild?.dispatchEvent(
                            new MouseEvent(EventType.MOUSE_MOVE, { bubbles: true, movementX: 1 })
                        );
                    } else if (!onButton && focused) {
                        // The menu clears its focus when the pointer leaves it
                        focused.dispatchEvent(
                            new MouseEvent(EventType.MOUSE_OUT, {
                                bubbles: true,
                                relatedTarget: targetWindow.document.body
                            })
                        );
                    }
                };

                // The dropdown signals its visibility before it renders the menu
                queueMicrotask(() => {
                    if (store.isDisposed) {
                        return;
                    }
                    // The menu is rendered by the context menu service, which gives no access to its elements
                    menuElement = targetWindow.document.querySelector<HTMLElement>(
                        `.context-view.${addTabMenuClassName} .monaco-menu`
                    );
                    mouseBlock = targetWindow.document.querySelector<HTMLElement>(
                        `.context-view.${addTabMenuClassName} > .context-view-block`
                    );
                    items = menuElement
                        ? [...menuElement.querySelectorAll<HTMLElement>('.action-item')].filter((item) =>
                              item.firstElementChild?.classList.contains('action-menu-item')
                          )
                        : [];
                    const description = getFirstEntryDescription();
                    const firstLabel = [...(items[0]?.firstElementChild?.children ?? [])].find((child) =>
                        child.classList.contains('action-label')
                    );
                    if (description && firstLabel) {
                        firstLabel.after($('span.add-tab-menu-entry-description', undefined, description));
                    }
                    if (highlightDefaultEntry) {
                        highlightDefault(true);
                    }
                });

                if (highlightDefaultEntry) {
                    store.add(
                        addDisposableListener(
                            targetWindow,
                            EventType.MOUSE_MOVE,
                            (e) => {
                                if (menuElement && !isAncestor(e.target as Node, menuElement)) {
                                    highlightDefault(this._isOverButton(e));
                                }
                            },
                            true
                        )
                    );
                }
            })
        );
    }

    /**
     * Logs the journey through the menu: it was opened, then an entry was picked or it was dismissed.
     */
    private _registerMenuTelemetry(
        menuId: MenuId,
        dropdown: DropdownMenuActionViewItem,
        toolbar: WorkbenchToolBar,
        telemetryService: ITelemetryService
    ): void {
        type EditorAddTabMenuEvent = {
            kind: 'opened' | 'picked' | 'dismissed';
            menuId: string;
            entry: string | undefined;
        };
        type EditorAddTabMenuClassification = {
            owner: 'hediet';
            comment: 'How the add tab (+) button at the end of the editor tabs is used.';
            kind: {
                classification: 'SystemMetaData';
                purpose: 'FeatureInsight';
                comment: 'opened: the menu was opened. picked: an entry was picked. dismissed: the menu was closed without picking an entry.';
            };
            menuId: {
                classification: 'SystemMetaData';
                purpose: 'FeatureInsight';
                comment: 'The menu of the button, e.g. the one of the workbench or of the Agents window.';
            };
            entry: {
                classification: 'SystemMetaData';
                purpose: 'FeatureInsight';
                comment: 'The command id of the picked entry.';
            };
        };
        const log = (kind: EditorAddTabMenuEvent['kind'], entry?: string) =>
            telemetryService.publicLog2<EditorAddTabMenuEvent, EditorAddTabMenuClassification>('editorAddTabMenu', {
                kind,
                menuId: menuId.id,
                entry
            });

        let picked = false;
        // The dropdown runs its entries with the action runner of the toolbar
        this._register(
            toolbar.actionRunner.onWillRun((e) => {
                if (e.action.id === addTabActionId) {
                    return;
                }
                picked = true;
                log('picked', e.action.id);
            })
        );
        this._register(
            dropdown.onDidChangeVisibility((visible) => {
                if (visible) {
                    picked = false;
                    log('opened');
                    return;
                }
                // The menu hides before the picked entry runs, in the same task
                queueMicrotask(() => {
                    if (!picked) {
                        log('dismissed');
                    }
                });
            })
        );
    }
}

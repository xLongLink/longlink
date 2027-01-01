/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onDidChangeFullscreen } from '@vswork/core/browser/browser.js';
import { $, getActiveWindow, hide, show } from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { asPromise } from '@vswork/core/common/async.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { DisposableStore, markAsSingleton, MutableDisposable } from '@vswork/core/common/lifecycle.js';
import { isNative } from '@vswork/core/common/platform.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { Categories } from '@vswork/platform/action/common/actionCommonCategories.js';
import { Action2, MenuId, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ContextKeyExpr, IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import { hasCustomTitlebar } from '@vswork/platform/window/common/window.js';

import {
    IsAuxiliaryWindowContext,
    IsAuxiliaryWindowFocusedContext,
    IsCompactTitleBarContext
} from '@/vs/workbench/common/contextkeys.js';
import { EditorCloseContext } from '@/vs/workbench/common/editor.js';
import {
    IAuxiliaryWindowOpenOptions,
    IAuxiliaryWindowService
} from '@/vs/workbench/services/auxiliaryWindow/browser/auxiliaryWindowService.js';
import {
    GroupActivationReason,
    GroupsOrder,
    IAuxiliaryEditorPart
} from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { IHostService } from '@/vs/workbench/services/host/browser/host.js';
import {
    IWorkbenchLayoutService,
    Parts,
    shouldShowCustomTitleBar
} from '@/vs/workbench/services/layout/browser/layoutService.js';
import { ILifecycleService } from '@/vs/workbench/services/lifecycle/common/lifecycle.js';
import { IStatusbarService } from '@/vs/workbench/services/statusbar/browser/statusbar.js';
import { ITitleService } from '@/vs/workbench/services/title/browser/titleService.js';
import { IAuxiliaryTitlebarPart } from '@/vs/workbench/browser/parts/titlebar/titlebarPart.js';
import { WindowTitle } from '@/vs/workbench/browser/parts/titlebar/windowTitle.js';
import { IEditorGroupView, IEditorPartsView } from '@/vs/workbench/browser/parts/editor/editor.js';
import { EditorPart, IEditorPartUIState } from '@/vs/workbench/browser/parts/editor/editorPart.js';

export interface IAuxiliaryEditorPartOpenOptions extends IAuxiliaryWindowOpenOptions {
    readonly state?: IEditorPartUIState;
    /** A compact window stays compact when it is split (e.g. a chat with a document beside it), instead of leaving compact mode. */
    readonly compactAllowsSplit?: boolean;
}

export interface ICreateAuxiliaryEditorPartResult {
    readonly part: AuxiliaryEditorPartImpl;
    readonly instantiationService: IInstantiationService;
    readonly disposables: DisposableStore;
}

const compactWindowEmitter = markAsSingleton(new Emitter<{ windowId: number; compact: boolean | 'toggle' }>());

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'workbench.action.toggleCompactAuxiliaryWindow',
                title: localize2('toggleCompactAuxiliaryWindow', 'Toggle Window Compact Mode'),
                category: Categories.View,
                f1: true,
                precondition: IsAuxiliaryWindowFocusedContext
            });
        }

        override run(): Promise<void> {
            return asPromise(() => {
                compactWindowEmitter.fire({ windowId: getActiveWindow().vscodeWindowId, compact: 'toggle' });
            });
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'workbench.action.enableCompactAuxiliaryWindow',
                title: localize('enableCompactAuxiliaryWindow', 'Turn On Compact Mode'),
                icon: Codicon.screenFull,
                menu: {
                    id: MenuId.LayoutControlMenu,
                    when: ContextKeyExpr.and(IsCompactTitleBarContext.toNegated(), IsAuxiliaryWindowContext),
                    order: 0,
                    group: 'navigation'
                }
            });
        }

        override run(): Promise<void> {
            return asPromise(() => {
                compactWindowEmitter.fire({ windowId: getActiveWindow().vscodeWindowId, compact: true });
            });
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'workbench.action.disableCompactAuxiliaryWindow',
                title: localize('disableCompactAuxiliaryWindow', 'Turn Off Compact Mode'),
                icon: Codicon.screenNormal,
                menu: {
                    id: MenuId.LayoutControlMenu,
                    when: ContextKeyExpr.and(IsCompactTitleBarContext, IsAuxiliaryWindowContext),
                    order: 0,
                    group: 'navigation'
                }
            });
        }

        override run(): Promise<void> {
            return asPromise(() => {
                compactWindowEmitter.fire({ windowId: getActiveWindow().vscodeWindowId, compact: false });
            });
        }
    }
);

export class AuxiliaryEditorPart {
    private static STATUS_BAR_VISIBILITY = 'workbench.statusBar.visible';

    constructor(
        private readonly editorPartsView: IEditorPartsView,
        @IInstantiationService
        private readonly instantiationService: IInstantiationService,
        @IAuxiliaryWindowService
        private readonly auxiliaryWindowService: IAuxiliaryWindowService,
        @ILifecycleService private readonly lifecycleService: ILifecycleService,
        @IConfigurationService
        private readonly configurationService: IConfigurationService,
        @IStatusbarService private readonly statusbarService: IStatusbarService,
        @ITitleService private readonly titleService: ITitleService,
        @IEditorService private readonly editorService: IEditorService,
        @IWorkbenchLayoutService
        private readonly layoutService: IWorkbenchLayoutService
    ) {}

    async create(label: string, options?: IAuxiliaryEditorPartOpenOptions): Promise<ICreateAuxiliaryEditorPartResult> {
        const { configurationService } = this;
        const disposables = new DisposableStore();

        let compact = Boolean(options?.compact);
        const compactAllowsSplit = Boolean(options?.compactAllowsSplit);

        function computeEditorPartHeightOffset(): number {
            let editorPartHeightOffset = 0;

            if (statusbarVisible) {
                editorPartHeightOffset += statusbarPart.height;
            }

            if (titlebarPart && titlebarVisible) {
                editorPartHeightOffset += titlebarPart.height;
            }

            return editorPartHeightOffset;
        }

        function updateStatusbarVisibility(fromEvent: boolean): void {
            if (statusbarVisible) {
                show(statusbarPart.container);
            } else {
                hide(statusbarPart.container);
            }

            if (fromEvent) {
                auxiliaryWindow.layout();
            }
        }

        function updateTitlebarVisibility(fromEvent: boolean): void {
            if (!titlebarPart) {
                return;
            }

            if (titlebarVisible) {
                show(titlebarPart.container);
            } else {
                hide(titlebarPart.container);
            }

            if (fromEvent) {
                auxiliaryWindow.layout();
            }
        }

        function updateCompact(newCompact: boolean): void {
            if (newCompact === compact) {
                return;
            }

            compact = newCompact;
            auxiliaryWindow.updateOptions({ compact });
            titlebarPart?.updateOptions({ compact });
            editorPart.updateOptions({ compact, compactAllowsSplit });

            const oldStatusbarVisible = statusbarVisible;
            statusbarVisible =
                !compact && configurationService.getValue<boolean>(AuxiliaryEditorPart.STATUS_BAR_VISIBILITY) !== false;
            if (oldStatusbarVisible !== statusbarVisible) {
                updateStatusbarVisibility(true);
            }
        }

        // Auxiliary Window
        const auxiliaryWindow = disposables.add(await this.auxiliaryWindowService.open(options));

        // Editor Part
        const editorPartContainer = $('.part.editor', { role: 'main' });
        editorPartContainer.style.position = 'relative';
        auxiliaryWindow.container.appendChild(editorPartContainer);

        const editorPart = disposables.add(
            this.instantiationService.createInstance(
                AuxiliaryEditorPartImpl,
                auxiliaryWindow.window.vscodeWindowId,
                this.editorPartsView,
                options?.state,
                label
            )
        );
        editorPart.updateOptions({ compact, compactAllowsSplit });
        disposables.add(this.editorPartsView.registerPart(editorPart));
        editorPart.create(editorPartContainer);

        const scopedEditorPartInstantiationService = disposables.add(
            editorPart.scopedInstantiationService.createChild(
                new ServiceCollection([IEditorService, this.editorService.createScoped(editorPart, disposables)])
            )
        );

        // Titlebar
        let titlebarPart: IAuxiliaryTitlebarPart | undefined = undefined;
        let titlebarVisible = false;
        const useCustomTitle = isNative && hasCustomTitlebar(this.configurationService); // custom title in aux windows only enabled in native
        if (useCustomTitle) {
            titlebarPart = disposables.add(
                this.titleService.createAuxiliaryTitlebarPart(
                    auxiliaryWindow.container,
                    editorPart,
                    scopedEditorPartInstantiationService
                )
            );
            titlebarPart.updateOptions({ compact });
            titlebarVisible = shouldShowCustomTitleBar(this.configurationService, auxiliaryWindow.window, undefined);

            const handleTitleBarVisibilityEvent = () => {
                const oldTitlebarPartVisible = titlebarVisible;
                titlebarVisible = shouldShowCustomTitleBar(
                    this.configurationService,
                    auxiliaryWindow.window,
                    undefined
                );
                if (oldTitlebarPartVisible !== titlebarVisible) {
                    updateTitlebarVisibility(true);
                }
            };

            disposables.add(titlebarPart.onDidChange(() => auxiliaryWindow.layout()));
            disposables.add(this.layoutService.onDidChangePartVisibility(() => handleTitleBarVisibilityEvent()));
            disposables.add(
                onDidChangeFullscreen((windowId) => {
                    if (windowId !== auxiliaryWindow.window.vscodeWindowId) {
                        return; // ignore all but our window
                    }

                    handleTitleBarVisibilityEvent();
                })
            );

            updateTitlebarVisibility(false);
        } else {
            disposables.add(scopedEditorPartInstantiationService.createInstance(WindowTitle, auxiliaryWindow.window));
        }

        // Statusbar
        const statusbarPart = disposables.add(
            this.statusbarService.createAuxiliaryStatusbarPart(
                auxiliaryWindow.container,
                scopedEditorPartInstantiationService
            )
        );
        let statusbarVisible =
            !compact &&
            this.configurationService.getValue<boolean>(AuxiliaryEditorPart.STATUS_BAR_VISIBILITY) !== false;
        disposables.add(
            this.configurationService.onDidChangeConfiguration((e) => {
                if (e.affectsConfiguration(AuxiliaryEditorPart.STATUS_BAR_VISIBILITY)) {
                    statusbarVisible =
                        !compact &&
                        this.configurationService.getValue<boolean>(AuxiliaryEditorPart.STATUS_BAR_VISIBILITY) !==
                            false;

                    updateStatusbarVisibility(true);
                }
            })
        );

        updateStatusbarVisibility(false);

        // Lifecycle
        const editorCloseListener = disposables.add(
            Event.once(editorPart.onWillClose)(() => auxiliaryWindow.window.close())
        );
        disposables.add(
            Event.once(auxiliaryWindow.onUnload)(() => {
                if (disposables.isDisposed) {
                    return; // the close happened as part of an earlier dispose call
                }

                editorCloseListener.dispose();
                editorPart.close();
                disposables.dispose();
            })
        );
        disposables.add(Event.once(this.lifecycleService.onDidShutdown)(() => disposables.dispose()));
        disposables.add(
            auxiliaryWindow.onBeforeUnload((event) => {
                for (const group of editorPart.groups) {
                    for (const editor of group.editors) {
                        // Closing an auxiliary window with opened editors
                        // will move the editors to the main window. As such,
                        // we need to validate that we can move and otherwise
                        // prevent the window from closing.
                        const canMoveVeto = editor.canMove(group.id, this.editorPartsView.mainPart.activeGroup.id);
                        if (typeof canMoveVeto === 'string') {
                            group.openEditor(editor)?.catch(onUnexpectedError);
                            event.veto(canMoveVeto);
                            return;
                        }
                    }
                }
            })
        );

        // Layout: specifically `onWillLayout` to have a chance
        // to build the aux editor part before other components
        // have a chance to react.
        disposables.add(
            auxiliaryWindow.onWillLayout((dimension) => {
                const titlebarPartHeight = titlebarPart?.height ?? 0;
                titlebarPart?.layout(dimension.width, titlebarPartHeight, 0, 0);

                const editorPartHeight = dimension.height - computeEditorPartHeightOffset();
                editorPart.layout(dimension.width, editorPartHeight, titlebarPartHeight, 0);

                statusbarPart.layout(dimension.width, statusbarPart.height, dimension.height - statusbarPart.height, 0);
            })
        );
        auxiliaryWindow.layout();

        // Compact mode
        disposables.add(
            compactWindowEmitter.event((e) => {
                if (e.windowId === auxiliaryWindow.window.vscodeWindowId) {
                    let newCompact: boolean;
                    if (typeof e.compact === 'boolean') {
                        newCompact = e.compact;
                    } else {
                        newCompact = !compact;
                    }
                    updateCompact(newCompact);
                }
            })
        );

        disposables.add(
            editorPart.onDidAddGroup((group) => {
                if (!compactAllowsSplit) {
                    updateCompact(false); // leave compact mode when a group is added
                }

                disposables.add(
                    group.onDidActiveEditorChange(() => {
                        if (group.count > 1) {
                            updateCompact(false); // leave compact mode when more than 1 editor is active
                        }
                    })
                );
            })
        );

        disposables.add(
            editorPart.activeGroup.onDidActiveEditorChange(() => {
                if (editorPart.activeGroup.count > 1) {
                    updateCompact(false); // leave compact mode when more than 1 editor is active
                }
            })
        );

        // Have a scoped instantiation service that is scoped to the auxiliary window
        const scopedInstantiationService = disposables.add(
            scopedEditorPartInstantiationService.createChild(
                new ServiceCollection([
                    IStatusbarService,
                    this.statusbarService.createScoped(statusbarPart, disposables)
                ])
            )
        );

        return { part: editorPart, instantiationService: scopedInstantiationService, disposables };
    }
}

/**
 * The editor part of an auxiliary window, which {@link AuxiliaryEditorPart} creates. Exported for tests only.
 */
export class AuxiliaryEditorPartImpl extends EditorPart implements IAuxiliaryEditorPart {
    private static COUNTER = 1;

    private readonly _onWillClose = this._register(new Emitter<void>());
    readonly onWillClose = this._onWillClose.event;

    private readonly optionsDisposable = this._register(new MutableDisposable());

    private isCompact = false;
    private _compactAllowsSplit = false;

    /** Whether the window stays compact when split; restored with the window. */
    get compactAllowsSplit(): boolean {
        return this._compactAllowsSplit;
    }

    constructor(
        windowId: number,
        editorPartsView: IEditorPartsView,
        private readonly state: IEditorPartUIState | undefined,
        groupsLabel: string,
        @IInstantiationService instantiationService: IInstantiationService,
        @IThemeService themeService: IThemeService,
        @IConfigurationService configurationService: IConfigurationService,
        @IStorageService storageService: IStorageService,
        @IWorkbenchLayoutService layoutService: IWorkbenchLayoutService,
        @IHostService hostService: IHostService,
        @IContextKeyService contextKeyService: IContextKeyService
    ) {
        const id = AuxiliaryEditorPartImpl.COUNTER++;
        super(
            editorPartsView,
            `workbench.parts.auxiliaryEditor.${id}`,
            groupsLabel,
            windowId,
            instantiationService,
            themeService,
            configurationService,
            storageService,
            layoutService,
            hostService,
            contextKeyService
        );
    }

    protected override handleContextKeys(): void {
        const isAuxiliaryWindowContext = IsAuxiliaryWindowContext.bindTo(this.scopedContextKeyService);
        isAuxiliaryWindowContext.set(true);

        super.handleContextKeys();
    }

    updateOptions(options: { compact: boolean; compactAllowsSplit?: boolean }): void {
        this.isCompact = options.compact;
        this._compactAllowsSplit = !!options.compactAllowsSplit;

        if (options.compact) {
            if (!this.optionsDisposable.value) {
                this.optionsDisposable.value = this.enforcePartOptions({
                    showTabs: 'none',
                    showBreadcrumbs: false,
                    closeEmptyGroups: true
                });
            }
        } else {
            this.optionsDisposable.clear();
        }
    }

    override getAddGroupLocation(location: IEditorGroupView): IEditorGroupView {
        if (this.isCompact && !this._compactAllowsSplit) {
            // When in compact mode, we prefer to open groups in the main part
            // as compact mode is typically meant for showing just 1 editor.
            return this.editorPartsView.mainPart.activeGroup;
        }

        return location;
    }

    override removeGroup(group: number | IEditorGroupView, preserveFocus?: boolean): void {
        // Close aux window when last group removed
        const groupView = this.assertGroupView(group);
        if (this.count === 1 && this.activeGroup === groupView) {
            this.doRemoveLastGroup(preserveFocus);
        }

        // Otherwise delegate to parent implementation
        else {
            super.removeGroup(group, preserveFocus);
        }
    }

    private doRemoveLastGroup(preserveFocus?: boolean): void {
        const restoreFocus = !preserveFocus && this.shouldRestoreFocus(this.container);

        // Activate next group when closing
        const mostRecentlyActiveGroups = this.editorPartsView.getGroups(GroupsOrder.MOST_RECENTLY_ACTIVE);
        const nextActiveGroup = mostRecentlyActiveGroups[1]; // [0] will be the current group we are about to dispose
        if (nextActiveGroup) {
            nextActiveGroup.groupsView.activateGroup(nextActiveGroup, undefined, GroupActivationReason.PART_CLOSE);
        }

        // Deal with focus: focus the next recently used group but skip
        // this if the next group is in the main part and the main part
        // is currently hidden, as that would make it visible.
        if (nextActiveGroup && restoreFocus) {
            const nextGroupInHiddenMainPart =
                nextActiveGroup.groupsView === this.editorPartsView.mainPart &&
                !this.layoutService.isVisible(Parts.EDITOR_PART, mainWindow);
            if (!nextGroupInHiddenMainPart) {
                nextActiveGroup.focus();
            }
        }

        this.doClose(false /* do not merge any confirming editors to main part */);
    }

    protected override loadState(): IEditorPartUIState | undefined {
        return this.state;
    }

    protected override saveState(): void {
        // disabled, auxiliary editor part state is tracked outside
    }

    close(options?: { preserveFocus?: boolean; closeContext?: EditorCloseContext }): boolean {
        return this.doClose(true /* merge all confirming editors to main part */, options);
    }

    private doClose(
        mergeConfirmingEditorsToMainPart: boolean,
        options?: { preserveFocus?: boolean; closeContext?: EditorCloseContext }
    ): boolean {
        let result = true;
        if (mergeConfirmingEditorsToMainPart) {
            // First close all editors that are non-confirming
            for (const group of this.groups) {
                group.closeAllEditors({ excludeConfirming: true, force: true, context: options?.closeContext });
            }

            // Then merge remaining to main part
            result = this.mergeGroupsToMainPart(undefined, options);
            if (!result) {
                return false; // Do not close when editors could not be merged back
            }
        }

        this._onWillClose.fire();

        return result;
    }
}

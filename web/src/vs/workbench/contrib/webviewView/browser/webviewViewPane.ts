/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { addDisposableListener, EventType, findParentWithClass, getWindow } from '@vswork/core/browser/dom.js';
import { CancellationTokenSource } from '@vswork/core/common/cancellation.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter } from '@vswork/core/common/event.js';
import { DisposableStore, IDisposable, MutableDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { MenuId } from '@vswork/platform/actions/common/actions.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { ExtensionIdentifier } from '@vswork/platform/extensions/common/extensions.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IProgressService } from '@vswork/platform/progress/common/progress.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';

import { ViewPane, ViewPaneShowActions } from '@/vs/workbench/browser/parts/views/viewPane.js';
import { IViewletViewOptions } from '@/vs/workbench/browser/parts/views/viewsViewlet.js';
import { Memento } from '@/vs/workbench/common/memento.js';
import { IViewBadge, IViewDescriptorService } from '@/vs/workbench/common/views.js';
import { IActivityService, NumberBadge } from '@/vs/workbench/services/activity/common/activity.js';
import { IExtensionService } from '@/vs/workbench/services/extensions/common/extensions.js';
import { IViewsService } from '@/vs/workbench/services/views/common/viewsService.js';
import {
    ExtensionKeyedWebviewOriginStore,
    IOverlayWebview,
    IWebviewService,
    WebviewContentPurpose
} from '@/vs/workbench/contrib/webview/browser/webview.js';
import { WebviewWindowDragMonitor } from '@/vs/workbench/contrib/webview/browser/webviewWindowDragMonitor.js';
import { IWebviewViewService, WebviewView } from '@/vs/workbench/contrib/webviewView/browser/webviewViewService.js';

const storageKeys = { webviewState: 'webviewState' } as const;

interface WebviewViewState {
    [storageKeys.webviewState]?: string | undefined;
}

export class WebviewViewPane extends ViewPane {
    private static _originStore?: ExtensionKeyedWebviewOriginStore;

    private static getOriginStore(storageService: IStorageService): ExtensionKeyedWebviewOriginStore {
        this._originStore ??= new ExtensionKeyedWebviewOriginStore('webviewViews.origins', storageService);
        return this._originStore;
    }

    private readonly _webview = this._register(new MutableDisposable<IOverlayWebview>());
    private readonly _webviewDisposables = this._register(new DisposableStore());
    private _activated = false;

    private _container?: HTMLElement;
    private _rootContainer?: HTMLElement;

    private readonly defaultTitle: string;
    private setTitle: string | undefined;

    private badge: IViewBadge | undefined;
    private readonly activity = this._register(new MutableDisposable<IDisposable>());

    private readonly memento: Memento<WebviewViewState>;
    private readonly viewState: WebviewViewState;
    private readonly extensionId?: ExtensionIdentifier;

    constructor(
        options: IViewletViewOptions,
        @IConfigurationService configurationService: IConfigurationService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IContextMenuService contextMenuService: IContextMenuService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IKeybindingService keybindingService: IKeybindingService,
        @IOpenerService openerService: IOpenerService,
        @IHoverService hoverService: IHoverService,
        @IThemeService themeService: IThemeService,
        @IViewDescriptorService viewDescriptorService: IViewDescriptorService,
        @IActivityService private readonly activityService: IActivityService,
        @IExtensionService private readonly extensionService: IExtensionService,
        @IProgressService private readonly progressService: IProgressService,
        @IStorageService private readonly storageService: IStorageService,
        @IViewsService private readonly viewService: IViewsService,
        @IWebviewService private readonly webviewService: IWebviewService,
        @IWebviewViewService
        private readonly webviewViewService: IWebviewViewService
    ) {
        super(
            { ...options, titleMenuId: MenuId.ViewTitle, showActions: ViewPaneShowActions.WhenExpanded },
            keybindingService,
            contextMenuService,
            configurationService,
            contextKeyService,
            viewDescriptorService,
            instantiationService,
            openerService,
            themeService,
            hoverService
        );
        this.extensionId = options.fromExtensionId;
        this.defaultTitle = this.title;

        this.memento = new Memento(`webviewView.${this.id}`, storageService);
        this.viewState = this.memento.getMemento(StorageScope.WORKSPACE, StorageTarget.MACHINE);

        this._register(this.onDidChangeBodyVisibility(() => this.updateTreeVisibility()));

        this._register(
            this.webviewViewService.onNewResolverRegistered((e) => {
                if (e.viewType === this.id) {
                    // Potentially re-activate if we have a new resolver
                    this.updateTreeVisibility();
                }
            })
        );

        this.updateTreeVisibility();
    }

    private readonly _onDidChangeVisibility = this._register(new Emitter<boolean>());
    readonly onDidChangeVisibility = this._onDidChangeVisibility.event;

    private readonly _onDispose = this._register(new Emitter<void>());
    readonly onDispose = this._onDispose.event;

    override dispose() {
        this._onDispose.fire();

        super.dispose();
    }

    override focus(): void {
        super.focus();
        this._webview.value?.focus();
    }

    protected override renderBody(container: HTMLElement): void {
        super.renderBody(container);

        this._container = container;
        this._rootContainer = undefined;

        // The webview iframe lives in an overlay at the document root for DOM
        // reasons (iframes can't be reparented). This means it's outside the
        // normal Tab order of the sidebar. Add a tabbable proxy element so
        // keyboard users can Tab into the webview content.
        container.tabIndex = 0;
        container.setAttribute('role', 'document');
        this._register(
            addDisposableListener(container, 'focus', (e) => {
                if (e.target === container && this._webview.value) {
                    this._webview.value.focus();
                }
            })
        );

        this.layoutWebview();
    }

    protected override layoutBody(height: number, width: number): void {
        super.layoutBody(height, width);
        this.layoutWebview();
    }

    public override saveState() {
        if (this._webview.value) {
            this.viewState[storageKeys.webviewState] = this._webview.value.state;
        }

        this.memento.saveMemento();
        super.saveState();
    }

    private updateTreeVisibility() {
        if (this.isBodyVisible()) {
            this.activate();
            this._webview.value?.claim(this, getWindow(this.element), undefined);
        } else {
            this._webview.value?.release(this);
        }
    }

    private activate() {
        if (this._activated) {
            return;
        }

        this._activated = true;

        const origin = this.extensionId
            ? WebviewViewPane.getOriginStore(this.storageService).getOrigin(this.id, this.extensionId)
            : undefined;
        const webview = this.webviewService.createWebviewOverlay({
            origin,
            providedViewType: this.id,
            title: this.title,
            options: { purpose: WebviewContentPurpose.WebviewView },
            contentOptions: {},
            extension: this.extensionId ? { id: this.extensionId } : undefined
        });
        webview.state = this.viewState[storageKeys.webviewState];
        this._webview.value = webview;

        this.layoutWebview();

        this._webviewDisposables.add(
            toDisposable(() => {
                this._webview.value?.release(this);
            })
        );

        this._webviewDisposables.add(
            webview.onDidUpdateState(() => {
                this.viewState[storageKeys.webviewState] = webview.state;
            })
        );

        // Re-dispatch all drag events back to the drop target to support view drag drop
        for (const event of [
            EventType.DRAG,
            EventType.DRAG_END,
            EventType.DRAG_ENTER,
            EventType.DRAG_LEAVE,
            EventType.DRAG_START
        ]) {
            this._webviewDisposables.add(
                addDisposableListener(this._webview.value.container, event, (e) => {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    this.dropTargetElement.dispatchEvent(new DragEvent(e.type, e));
                })
            );
        }

        this._webviewDisposables.add(new WebviewWindowDragMonitor(getWindow(this.element), () => this._webview.value));

        const source = this._webviewDisposables.add(new CancellationTokenSource());

        // Cancel in-flight revival when the webview is torn down (dispose or re-activation)
        // so the webview view service drops any pending `_awaitingRevival` entry for this view.
        this._webviewDisposables.add(toDisposable(() => source.cancel()));

        this.withProgress(async () => {
            await this.extensionService.activateByEvent(`onView:${this.id}`);

            const getTitle = () => this.setTitle;
            const getDescription = () => this.titleDescription;
            const getBadge = () => this.badge;
            const updateTitle = this.updateTitle.bind(this);
            const updateDescription = this.updateTitleDescription.bind(this);
            const updateBadge = this.updateBadge.bind(this);
            const webviewView: WebviewView = {
                webview,
                onDidChangeVisibility: this.onDidChangeBodyVisibility,
                onDispose: this.onDispose,

                get title(): string | undefined {
                    return getTitle();
                },
                set title(value: string | undefined) {
                    updateTitle(value);
                },

                get description(): string | undefined {
                    return getDescription();
                },
                set description(value: string | undefined) {
                    updateDescription(value);
                },

                get badge(): IViewBadge | undefined {
                    return getBadge();
                },
                set badge(badge: IViewBadge | undefined) {
                    updateBadge(badge);
                },

                dispose: () => {
                    // Only reset and clear the webview itself. Don't dispose of the view container
                    this._activated = false;
                    this._webview.clear();
                    this._webviewDisposables.clear();
                },

                show: (preserveFocus) => {
                    this.viewService.openView(this.id, !preserveFocus)?.catch(onUnexpectedError);
                }
            };

            await this.webviewViewService.resolve(this.id, webviewView, source.token);
        })?.catch(onUnexpectedError);
    }

    protected override updateTitle(value: string | undefined) {
        this.setTitle = value;
        super.updateTitle(typeof value === 'string' ? value : this.defaultTitle);
    }

    protected updateBadge(badge: IViewBadge | undefined) {
        if (this.badge?.value === badge?.value && this.badge?.tooltip === badge?.tooltip) {
            return;
        }

        this.badge = badge;
        if (badge) {
            const activity = { badge: new NumberBadge(badge.value, () => badge.tooltip), priority: 150 };
            this.activity.value = this.activityService.showViewActivity(this.id, activity);
        } else {
            this.activity.clear();
        }
    }

    private async withProgress(task: () => Promise<void>): Promise<void> {
        return this.progressService.withProgress({ location: this.id, delay: 500 }, task);
    }

    private layoutWebview() {
        const webviewEntry = this._webview.value;
        if (!this._container || !webviewEntry) {
            return;
        }

        if (!this._rootContainer || !this._rootContainer.isConnected) {
            this._rootContainer = this.findRootContainer(this._container);
        }

        webviewEntry.setAnchorElement(this._container, this._rootContainer);
    }

    private findRootContainer(container: HTMLElement): HTMLElement | undefined {
        return findParentWithClass(container, 'monaco-scrollable-element') ?? undefined;
    }
}

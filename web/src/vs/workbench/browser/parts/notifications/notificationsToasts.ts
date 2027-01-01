/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import '@/vs/workbench/browser/parts/notifications/media/notificationsToasts.css';
import {
    $,
    addDisposableListener,
    Dimension,
    EventType,
    getActiveElement,
    getClientArea,
    getDomNodePagePosition,
    getWindow,
    isAncestorOfActiveElement,
    isEditableElement,
    isHTMLElement,
    scheduleAtNextAnimationFrame
} from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { IntervalCounter } from '@vswork/core/common/async.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { DisposableStore, dispose, IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { ScrollbarVisibility } from '@vswork/core/common/scrollable.js';
import { assertReturnsDefined } from '@vswork/core/common/types.js';
import { localize } from '@vswork/core/nls.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKey, IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import {
    NotificationPriority,
    NotificationsFilter,
    Severity,
    withSeverityPrefix
} from '@vswork/platform/notification/common/notification.js';
import { asCssVariable } from '@vswork/platform/theme/common/colorRegistry.js';
import { IThemeService, Themable } from '@vswork/platform/theme/common/themeService.js';
import { DEFAULT_CUSTOM_TITLEBAR_HEIGHT } from '@vswork/platform/window/common/window.js';

import { NotificationsToastsVisibleContext } from '@/vs/workbench/common/contextkeys.js';
import {
    getNotificationsPosition,
    INotificationChangeEvent,
    INotificationsModel,
    INotificationViewItem,
    NotificationChangeType,
    NotificationsPosition,
    NotificationsSettings,
    NotificationViewItemContentChangeKind
} from '@/vs/workbench/common/notifications.js';
import { NOTIFICATIONS_BACKGROUND, NOTIFICATIONS_TOAST_BORDER } from '@/vs/workbench/common/theme.js';
import { IEditorGroupsService } from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { IHostService } from '@/vs/workbench/services/host/browser/host.js';
import { IWorkbenchLayoutService, Parts } from '@/vs/workbench/services/layout/browser/layoutService.js';
import { ILifecycleService, LifecyclePhase } from '@/vs/workbench/services/lifecycle/common/lifecycle.js';
import { INotificationsToastController } from '@/vs/workbench/browser/parts/notifications/notificationsCommands.js';
import { getNotificationActivityBarColumnWidth, observeNotificationActivityBarColumn } from '@/vs/workbench/browser/parts/notifications/notificationsLayout.js';
import { NotificationsList } from '@/vs/workbench/browser/parts/notifications/notificationsList.js';
import { onDidChangeNotificationRowHeight } from '@/vs/workbench/browser/parts/notifications/notificationsViewer.js';
import { PendingNotificationToasts } from '@/vs/workbench/browser/parts/notifications/pendingNotificationToasts.js';

interface INotificationToast {
    readonly item: INotificationViewItem;
    readonly list: NotificationsList;
    readonly container: HTMLElement;
    readonly toast: HTMLElement;
}

enum ToastVisibility {
    HIDDEN_OR_VISIBLE,
    HIDDEN,
    VISIBLE
}

export class NotificationsToasts extends Themable implements INotificationsToastController {
    private static readonly MAX_WIDTH = 450;
    private static readonly MAX_NOTIFICATIONS = 3;

    private static readonly PURGE_TIMEOUT: { [severity: number]: number } = {
        [Severity.Info]: 10000,
        [Severity.Warning]: 12000,
        [Severity.Error]: 15000
    };

    private static readonly SPAM_PROTECTION = {
        // Count for the number of notifications over 800ms...
        interval: 800,
        // ...and ensure we are not showing more than MAX_NOTIFICATIONS
        limit: this.MAX_NOTIFICATIONS
    };

    private readonly _onDidChangeVisibility = this._register(new Emitter<void>());
    readonly onDidChangeVisibility = this._onDidChangeVisibility.event;

    private _isVisible = false;
    get isVisible(): boolean {
        return !!this._isVisible;
    }

    private notificationsToastsContainer: HTMLElement | undefined;
    private workbenchDimensions: Dimension | undefined;
    private isNotificationsCenterVisible: boolean | undefined;

    private readonly mapNotificationToToast = new Map<INotificationViewItem, INotificationToast>();
    private readonly mapNotificationToDisposable = new Map<INotificationViewItem, IDisposable>();
    private readonly pendingToasts: PendingNotificationToasts<INotificationViewItem>;

    private readonly notificationsToastsVisibleContextKey: IContextKey<boolean>;

    private readonly addedToastsIntervalCounter = new IntervalCounter(NotificationsToasts.SPAM_PROTECTION.interval);

    constructor(
        private readonly container: HTMLElement,
        private readonly model: INotificationsModel,
        @IInstantiationService
        private readonly instantiationService: IInstantiationService,
        @IWorkbenchLayoutService
        private readonly layoutService: IWorkbenchLayoutService,
        @IThemeService themeService: IThemeService,
        @IEditorGroupsService
        private readonly editorGroupService: IEditorGroupsService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @ILifecycleService private readonly lifecycleService: ILifecycleService,
        @IHostService private readonly hostService: IHostService,
        @IWorkbenchEnvironmentService
        private readonly environmentService: IWorkbenchEnvironmentService,
        @IConfigurationService
        private readonly configurationService: IConfigurationService
    ) {
        super(themeService);

        this.notificationsToastsVisibleContextKey = NotificationsToastsVisibleContext.bindTo(contextKeyService);
        this.pendingToasts = this._register(
            new PendingNotificationToasts(
                (item) => this.model.notifications.includes(item),
                (item, other) => item.equals(other),
                (callback) => scheduleAtNextAnimationFrame(getWindow(this.container), callback)
            )
        );
        this._register(toDisposable(() => this.removeToasts()));
        this._register(onDidChangeNotificationRowHeight(() => this.updateNotificationHeights()));

        this.registerListeners();
    }

    private updateNotificationHeights(): void {
        this.mapNotificationToToast.forEach(({ list }) => list.updateNotificationHeights());

        const maxDimensions = this.computeMaxDimensions();
        if (maxDimensions.height) {
            this.layoutContainer(maxDimensions.height);
        }
    }

    private registerListeners(): void {
        // Layout
        this._register(
            this.layoutService.onDidLayoutMainContainer((dimension) => this.layout(Dimension.lift(dimension)))
        );

        // Position changes
        this._register(
            this.configurationService.onDidChangeConfiguration((e) => {
                if (e.affectsConfiguration(NotificationsSettings.NOTIFICATIONS_POSITION)) {
                    this.updateNotificationPosition();
                    this.layout(this.workbenchDimensions);
                }
            })
        );
        this._register(
            observeNotificationActivityBarColumn(this.container, () => this.layout(this.workbenchDimensions))
        );

        // Delay some tasks until after we have restored
        // to reduce UI pressure from the startup phase
        this.lifecycleService
            .when(LifecyclePhase.Restored)
            .then(() => {
                // Show toast for initial notifications if any
                this.model.notifications.forEach((notification) => this.addToast(notification));

                // Update toasts on notification changes
                this._register(this.model.onDidChangeNotification((e) => this.onDidChangeNotification(e)));
            })
            .catch(onUnexpectedError);

        // Filter
        this._register(
            this.model.onDidChangeFilter(({ global, sources }) => {
                if (global === NotificationsFilter.ERROR) {
                    this.hide();
                } else if (sources) {
                    for (const [notification] of this.mapNotificationToToast) {
                        if (
                            typeof notification.sourceId === 'string' &&
                            sources.get(notification.sourceId) === NotificationsFilter.ERROR &&
                            notification.severity !== Severity.Error &&
                            notification.priority !== NotificationPriority.URGENT
                        ) {
                            this.removeToast(notification);
                        }
                    }
                }
            })
        );
    }

    private updateNotificationPosition(): void {
        if (!this.notificationsToastsContainer) {
            return;
        }

        const position = getNotificationsPosition(this.configurationService);
        this.notificationsToastsContainer.classList.remove('bottom-right', 'bottom-left', 'top-right');
        this.notificationsToastsContainer.classList.add(position);

        this.updateTopOffset();
    }

    private updateTopOffset(): void {
        if (!this.notificationsToastsContainer) {
            return;
        }

        const position = getNotificationsPosition(this.configurationService);
        if (position === NotificationsPosition.TOP_RIGHT) {
            let topOffset = 3;
            if (this.layoutService.isVisible(Parts.TITLEBAR_PART, mainWindow)) {
                topOffset += DEFAULT_CUSTOM_TITLEBAR_HEIGHT;
            }
            this.notificationsToastsContainer.style.top = `${topOffset}px`;
        } else {
            this.notificationsToastsContainer.style.top = '';
        }
    }

    private onDidChangeNotification(e: INotificationChangeEvent): void {
        switch (e.kind) {
            case NotificationChangeType.ADD:
                return this.addToast(e.item);
            case NotificationChangeType.REMOVE:
                return this.removeToast(e.item);
        }
    }

    private addToast(item: INotificationViewItem): void {
        if (this.isNotificationsCenterVisible) {
            return; // do not show toasts while notification center is visible
        }

        if (this.environmentService.enableSmokeTestDriver) {
            return; // disable in smoke tests to prevent covering elements
        }

        if (item.priority === NotificationPriority.SILENT) {
            return; // do not show toasts for silenced notifications
        }

        if (item.priority === NotificationPriority.OPTIONAL) {
            const activeElement = getActiveElement();
            if (
                isHTMLElement(activeElement) &&
                isEditableElement(activeElement) &&
                this.isElementInNotificationQuarter(activeElement)
            ) {
                return; // skip showing optional toast that potentially covers input fields
            }
        }

        if (this.pendingToasts.tryReplace(item)) {
            return;
        }

        // Optimization: it is possible that a lot of notifications are being
        // added in a very short time. To prevent this kind of spam, we protect
        // against showing too many notifications at once. Since they can always
        // be accessed from the notification center, a user can always get to
        // them later on.
        // (see also https://github.com/microsoft/vscode/issues/107935)
        if (this.addedToastsIntervalCounter.increment() > NotificationsToasts.SPAM_PROTECTION.limit) {
            return;
        }

        this.pendingToasts.add(item, (pendingItem, itemDisposables) => {
            this.mapNotificationToDisposable.set(pendingItem, itemDisposables);
            this.doAddToast(pendingItem, itemDisposables);
        });
    }

    private isElementInNotificationQuarter(element: HTMLElement): boolean {
        const position = getNotificationsPosition(this.configurationService);
        const domPosition = getDomNodePagePosition(element);
        const clientArea = getClientArea(this.layoutService.mainContainer);

        switch (position) {
            case NotificationsPosition.BOTTOM_LEFT:
                return domPosition.left < clientArea.width / 2 && domPosition.top > clientArea.height / 2;
            case NotificationsPosition.TOP_RIGHT:
                return domPosition.left > clientArea.width / 2 && domPosition.top < clientArea.height / 2;
            case NotificationsPosition.BOTTOM_RIGHT:
            default:
                return domPosition.left > clientArea.width / 2 && domPosition.top > clientArea.height / 2;
        }
    }

    private doAddToast(item: INotificationViewItem, itemDisposables: DisposableStore): void {
        // Lazily create toasts containers
        let notificationsToastsContainer = this.notificationsToastsContainer;
        if (!notificationsToastsContainer) {
            notificationsToastsContainer = this.notificationsToastsContainer = $('.notifications-toasts');

            this.container.appendChild(notificationsToastsContainer);
        }

        // Apply position class
        this.updateNotificationPosition();

        // Make Visible
        notificationsToastsContainer.classList.add('visible');

        // Container
        const notificationToastContainer = $('.notification-toast-container');

        const firstToast = notificationsToastsContainer.firstChild;
        if (firstToast) {
            notificationsToastsContainer.insertBefore(notificationToastContainer, firstToast); // always first
        } else {
            notificationsToastsContainer.appendChild(notificationToastContainer);
        }

        // Toast
        const notificationToast = $('.notification-toast');
        notificationToastContainer.appendChild(notificationToast);

        // Create toast with item and show
        const notificationList = this.instantiationService.createInstance(NotificationsList, notificationToast, {
            telemetrySurface: 'toast',
            verticalScrollMode: ScrollbarVisibility.Hidden,
            widgetAriaLabel: (() => {
                if (!item.source) {
                    return withSeverityPrefix(
                        localize('notificationAriaLabel', '{0}, notification', item.message.raw),
                        item.severity
                    );
                }

                return withSeverityPrefix(
                    localize(
                        'notificationWithSourceAriaLabel',
                        '{0}, source: {1}, notification',
                        item.message.raw,
                        item.source
                    ),
                    item.severity
                );
            })()
        });
        itemDisposables.add(notificationList);

        const toast: INotificationToast = {
            item,
            list: notificationList,
            container: notificationToastContainer,
            toast: notificationToast
        };
        this.mapNotificationToToast.set(item, toast);

        // When disposed, remove as visible
        itemDisposables.add(toDisposable(() => this.updateToastVisibility(toast, false)));

        // Make visible
        notificationList.show();

        // Layout lists
        const maxDimensions = this.computeMaxDimensions();
        this.layoutLists(maxDimensions.width);

        // Show notification
        notificationList.updateNotificationsList(0, 0, [item]);

        // Layout container: only after we show the notification to ensure that
        // the height computation takes the content of it into account!
        this.layoutContainer(maxDimensions.height);

        // Re-draw entire item when expansion changes to reveal or hide details
        itemDisposables.add(
            item.onDidChangeExpansion(() => {
                notificationList.updateNotificationsList(0, 1, [item]);
            })
        );

        // Handle content changes
        // - actions: re-draw to properly show them
        // - message: update notification height unless collapsed
        itemDisposables.add(
            item.onDidChangeContent((e) => {
                switch (e.kind) {
                    case NotificationViewItemContentChangeKind.ACTIONS:
                        notificationList.updateNotificationsList(0, 1, [item]);
                        break;
                    case NotificationViewItemContentChangeKind.MESSAGE:
                        if (item.expanded) {
                            notificationList.updateNotificationHeight(item);
                        }
                        break;
                    case NotificationViewItemContentChangeKind.PROGRESS:
                        if (e.activeProgressChanged) {
                            notificationList.updateNotificationsList(0, 1, [item]);
                        }
                        break;
                }
            })
        );

        // Remove when item gets closed
        Event.once(item.onDidClose)(() => {
            this.removeToast(item);
        });

        // Automatically purge non-sticky notifications
        this.purgeNotification(item, notificationToastContainer, notificationList, itemDisposables);

        // Theming
        this.updateStyles();

        // Context Key
        this.notificationsToastsVisibleContextKey.set(true);

        // Animate in
        notificationToast.classList.add('notification-fade-in');
        itemDisposables.add(
            addDisposableListener(notificationToast, 'transitionend', () => {
                notificationToast.classList.remove('notification-fade-in');
                notificationToast.classList.add('notification-fade-in-done');
            })
        );

        // Mark as visible
        item.updateVisibility(true);

        // Events
        if (!this._isVisible) {
            this._isVisible = true;
            this._onDidChangeVisibility.fire();
        }
    }

    private purgeNotification(
        item: INotificationViewItem,
        notificationToastContainer: HTMLElement,
        notificationList: NotificationsList,
        disposables: DisposableStore
    ): void {
        // Track mouse over item
        let isMouseOverToast = false;
        disposables.add(
            addDisposableListener(notificationToastContainer, EventType.MOUSE_OVER, () => (isMouseOverToast = true))
        );
        disposables.add(
            addDisposableListener(notificationToastContainer, EventType.MOUSE_OUT, () => (isMouseOverToast = false))
        );

        // Install Timers to Purge Notification
        let purgeTimeoutHandle: ReturnType<typeof setTimeout>;
        let listener: IDisposable;

        const hideAfterTimeout = () => {
            purgeTimeoutHandle = setTimeout(() => {
                // If the window does not have focus, we wait for the window to gain focus
                // again before triggering the timeout again. This prevents an issue where
                // focussing the window could immediately hide the notification because the
                // timeout was triggered again.
                if (!this.hostService.hasFocus) {
                    if (!listener) {
                        listener = this.hostService.onDidChangeFocus((focus) => {
                            if (focus) {
                                hideAfterTimeout();
                            }
                        });
                        disposables.add(listener);
                    }
                }

                // Otherwise...
                else if (
                    item.sticky || // never hide sticky notifications
                    notificationList.hasFocus() || // never hide notifications with focus
                    isMouseOverToast // never hide notifications under mouse
                ) {
                    hideAfterTimeout();
                } else {
                    this.removeToast(item);
                }
            }, NotificationsToasts.PURGE_TIMEOUT[item.severity]);
        };

        hideAfterTimeout();

        disposables.add(toDisposable(() => clearTimeout(purgeTimeoutHandle)));
    }

    private removeToast(item: INotificationViewItem): void {
        let focusEditor = false;

        this.pendingToasts.remove(item);

        // UI
        const notificationToast = this.mapNotificationToToast.get(item);
        if (notificationToast) {
            const toastHasDOMFocus = isAncestorOfActiveElement(notificationToast.container);
            if (toastHasDOMFocus) {
                focusEditor = !(this.focusNext() || this.focusPrevious()); // focus next if any, otherwise focus editor
            }

            this.mapNotificationToToast.delete(item);
        }

        // Disposables
        const notificationDisposables = this.mapNotificationToDisposable.get(item);
        if (notificationDisposables) {
            dispose(notificationDisposables);

            this.mapNotificationToDisposable.delete(item);
        }

        // Layout if we still have toasts
        if (this.mapNotificationToToast.size > 0) {
            this.layout(this.workbenchDimensions);
        }

        // Otherwise hide if no more toasts to show
        else {
            this.doHide();

            // Move focus back to editor group as needed
            if (focusEditor) {
                this.editorGroupService.activeGroup.focus();
            }
        }
    }

    private removeToasts(): void {
        // Pending
        this.pendingToasts.clear();

        // Toast
        this.mapNotificationToToast.clear();

        // Disposables
        this.mapNotificationToDisposable.forEach((disposable) => dispose(disposable));
        this.mapNotificationToDisposable.clear();

        this.doHide();
    }

    private doHide(): void {
        this.notificationsToastsContainer?.classList.remove('visible');

        // Context Key
        this.notificationsToastsVisibleContextKey.set(false);

        // Events
        if (this._isVisible) {
            this._isVisible = false;
            this._onDidChangeVisibility.fire();
        }
    }

    hide(): void {
        const focusEditor = this.notificationsToastsContainer
            ? isAncestorOfActiveElement(this.notificationsToastsContainer)
            : false;

        this.removeToasts();

        if (focusEditor) {
            this.editorGroupService.activeGroup.focus();
        }
    }

    focus(): boolean {
        const toasts = this.getToasts(ToastVisibility.VISIBLE);
        if (toasts.length > 0) {
            toasts[0].list.focusFirst();

            return true;
        }

        return false;
    }

    focusNext(): boolean {
        const toasts = this.getToasts(ToastVisibility.VISIBLE);
        for (let i = 0; i < toasts.length; i++) {
            const toast = toasts[i];
            if (toast.list.hasFocus()) {
                const nextToast = toasts[i + 1];
                if (nextToast) {
                    nextToast.list.focusFirst();

                    return true;
                }

                break;
            }
        }

        return false;
    }

    focusPrevious(): boolean {
        const toasts = this.getToasts(ToastVisibility.VISIBLE);
        for (let i = 0; i < toasts.length; i++) {
            const toast = toasts[i];
            if (toast.list.hasFocus()) {
                const previousToast = toasts[i - 1];
                if (previousToast) {
                    previousToast.list.focusFirst();

                    return true;
                }

                break;
            }
        }

        return false;
    }

    focusFirst(): boolean {
        const toast = this.getToasts(ToastVisibility.VISIBLE)[0];
        if (toast) {
            toast.list.focusFirst();

            return true;
        }

        return false;
    }

    focusLast(): boolean {
        const toasts = this.getToasts(ToastVisibility.VISIBLE);
        if (toasts.length > 0) {
            toasts[toasts.length - 1].list.focusFirst();

            return true;
        }

        return false;
    }

    update(isCenterVisible: boolean): void {
        if (this.isNotificationsCenterVisible !== isCenterVisible) {
            this.isNotificationsCenterVisible = isCenterVisible;

            // Hide all toasts when the notificationcenter gets visible
            if (this.isNotificationsCenterVisible) {
                this.removeToasts();
            }
        }
    }

    override updateStyles(): void {
        this.mapNotificationToToast.forEach(({ toast }) => {
            toast.style.background = asCssVariable(NOTIFICATIONS_BACKGROUND);

            const borderColor = this.getColor(NOTIFICATIONS_TOAST_BORDER);
            toast.style.border = borderColor ? `1px solid ${borderColor}` : '';
        });
    }

    private getToasts(state: ToastVisibility): INotificationToast[] {
        const notificationToasts: INotificationToast[] = [];

        this.mapNotificationToToast.forEach((toast) => {
            switch (state) {
                case ToastVisibility.HIDDEN_OR_VISIBLE:
                    notificationToasts.push(toast);
                    break;
                case ToastVisibility.HIDDEN:
                    if (!this.isToastInDOM(toast)) {
                        notificationToasts.push(toast);
                    }
                    break;
                case ToastVisibility.VISIBLE:
                    if (this.isToastInDOM(toast)) {
                        notificationToasts.push(toast);
                    }
                    break;
            }
        });

        return notificationToasts.reverse(); // from newest to oldest
    }

    layout(dimension: Dimension | undefined): void {
        this.workbenchDimensions = dimension;

        const maxDimensions = this.computeMaxDimensions();

        // Update position offset
        this.updateTopOffset();

        // Hide toasts that exceed height
        if (maxDimensions.height) {
            this.layoutContainer(maxDimensions.height);
        }

        // Layout all lists of toasts
        this.layoutLists(maxDimensions.width);
    }

    private computeMaxDimensions(): Dimension {
        const maxWidth = NotificationsToasts.MAX_WIDTH;

        let availableWidth = maxWidth;
        let availableHeight: number | undefined;

        if (this.workbenchDimensions) {
            // Make sure notifications are not exceding available width
            availableWidth = this.workbenchDimensions.width;
            availableWidth -= 2 * 8; // adjust for paddings left and right
            availableWidth -= getNotificationActivityBarColumnWidth(this.container);

            // Make sure notifications are not exceeding available height
            availableHeight = this.workbenchDimensions.height;
            if (this.layoutService.isVisible(Parts.STATUSBAR_PART, mainWindow)) {
                availableHeight -= 22; // adjust for status bar
            }

            if (this.layoutService.isVisible(Parts.TITLEBAR_PART, mainWindow)) {
                availableHeight -= 22; // adjust for title bar
            }

            availableHeight -= 2 * 12; // adjust for paddings top and bottom
        }

        return new Dimension(Math.max(0, Math.min(maxWidth, availableWidth)), availableHeight ?? 0);
    }

    private layoutLists(width: number): void {
        this.mapNotificationToToast.forEach(({ list }) => list.layout(width));
    }

    private layoutContainer(heightToGive: number): void {
        // Allow the full height for 1 toast but adjust for multiple toasts
        // so that a stack of notifications does not exceed all the way up

        let singleToastHeightToGive = heightToGive;
        let multipleToastsHeightToGive = Math.round(heightToGive * 0.618);

        const toasts = this.getToasts(ToastVisibility.HIDDEN_OR_VISIBLE);
        for (const toast of toasts) {
            // In order to measure the client height, the element cannot have display: none
            toast.container.style.opacity = '0';
            this.updateToastVisibility(toast, true);
        }

        const toastHeights = toasts.map((toast) => toast.container.offsetHeight);
        let visibleToasts = 0;
        for (let i = 0; i < toasts.length; i++) {
            const toast = toasts[i];
            const toastHeight = toastHeights[i];
            singleToastHeightToGive -= toastHeight;
            multipleToastsHeightToGive -= toastHeight;

            let makeVisible = false;
            if (visibleToasts === NotificationsToasts.MAX_NOTIFICATIONS) {
                makeVisible = false; // never show more than MAX_NOTIFICATIONS
            } else if (
                (visibleToasts === 0 && singleToastHeightToGive >= 0) ||
                (visibleToasts > 0 && multipleToastsHeightToGive >= 0)
            ) {
                makeVisible = true; // hide toast if available height is too little
            }

            // Hide or show toast based on context
            this.updateToastVisibility(toast, makeVisible);
            toast.container.style.opacity = '';
            toast.list.setTelemetryVisibility(makeVisible);

            if (makeVisible) {
                visibleToasts++;
            }
        }
    }

    private updateToastVisibility(toast: INotificationToast, visible: boolean): void {
        if (!visible) {
            toast.list.setTelemetryVisibility(false);
        }
        if (this.isToastInDOM(toast) === visible) {
            return;
        }

        // Update visibility in DOM
        const notificationsToastsContainer = assertReturnsDefined(this.notificationsToastsContainer);
        if (visible) {
            notificationsToastsContainer.appendChild(toast.container);
        } else {
            toast.container.remove();
        }

        // Update visibility in model
        toast.item.updateVisibility(visible);
    }

    private isToastInDOM(toast: INotificationToast): boolean {
        return !!toast.container.parentElement;
    }
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { disposableTimeout } from '@/base/common/async.js';
import { Emitter } from '@/base/common/event.js';
import { Disposable, DisposableStore, MutableDisposable } from '@/base/common/lifecycle.js';
import { localize } from '@/nls.js';
import { IConfigurationService } from '@/platform/configuration/common/configuration.js';
import { INotificationService, NotificationsFilter } from '@/platform/notification/common/notification.js';

import {
    getNotificationsPosition,
    INotificationChangeEvent,
    INotificationsModel,
    INotificationViewItem,
    NotificationChangeType,
    NotificationsPosition,
    NotificationsSettings
} from '@/workbench/common/notifications.js';
import {
    IStatusbarEntry,
    IStatusbarEntryAccessor,
    IStatusbarService,
    StatusbarAlignment
} from '@/workbench/services/statusbar/browser/statusbar.js';
import { HIDE_NOTIFICATIONS_CENTER, SHOW_NOTIFICATIONS_CENTER } from '@/workbench/browser/parts/notifications/notificationsCommands.js';

export class NotificationsStatus extends Disposable {
    private readonly notificationsCenterStatusItem = this._register(new MutableDisposable<IStatusbarEntryAccessor>());
    private readonly newNotifications = new Set<INotificationViewItem>();
    private get newNotificationsCount(): number {
        return this.newNotifications.size;
    }
    private readonly _onDidChangeActivity = this._register(new Emitter<string | undefined>());
    readonly onDidChangeActivity = this._onDidChangeActivity.event;
    private _activity: string | undefined;
    get activity(): string | undefined {
        return this._activity;
    }

    private readonly statusMessage = this._register(new DisposableStore());

    private isNotificationsCenterVisible: boolean = false;
    private isNotificationsToastsVisible: boolean = false;

    private currentAlignment: StatusbarAlignment | undefined;

    constructor(
        private readonly model: INotificationsModel,
        @IStatusbarService private readonly statusbarService: IStatusbarService,
        @INotificationService
        private readonly notificationService: INotificationService,
        @IConfigurationService
        private readonly configurationService: IConfigurationService
    ) {
        super();

        this.updateNotificationsCenterStatusItem();

        this.updateStatusMessage();

        this.registerListeners();
    }

    private registerListeners(): void {
        this._register(this.model.onDidChangeNotification((e) => this.onDidChangeNotification(e)));
        this._register(this.model.onDidChangeStatusMessage(() => this.updateStatusMessage()));
        this._register(this.notificationService.onDidChangeFilter(() => this.updateNotificationsCenterStatusItem()));
        this._register(
            this.configurationService.onDidChangeConfiguration((e) => {
                if (e.affectsConfiguration(NotificationsSettings.NOTIFICATIONS_POSITION)) {
                    this.updateNotificationsCenterStatusItem();
                }
            })
        );
    }

    private onDidChangeNotification(e: INotificationChangeEvent): void {
        // Consider a notification as unread as long as it only
        // appeared as toast and not in the notification center
        if (!this.isNotificationsCenterVisible) {
            if (e.kind === NotificationChangeType.ADD) {
                this.newNotifications.add(e.item);
            } else if (e.kind === NotificationChangeType.REMOVE) {
                this.newNotifications.delete(e.item);
            }
        }

        // Update in status bar
        this.updateNotificationsCenterStatusItem();
    }

    private updateNotificationsCenterStatusItem(): void {
        // Figure out how many notifications have progress only if neither
        // toasts are visible nor center is visible. In that case we still
        // want to give a hint to the user that something is running.
        let notificationsInProgress = 0;
        if (!this.isNotificationsCenterVisible && !this.isNotificationsToastsVisible) {
            for (const notification of this.model.notifications) {
                if (notification.hasActiveProgress) {
                    notificationsInProgress++;
                }
            }
        }
        const activity =
            notificationsInProgress > 0 || this.newNotificationsCount > 0
                ? this.getTooltip(notificationsInProgress)
                : undefined;
        if (this._activity !== activity) {
            this._activity = activity;
            this._onDidChangeActivity.fire(activity);
        }

        // Show the status bar entry depending on do not disturb setting

        let statusProperties: IStatusbarEntry = {
            name: localize('status.notifications', 'Notifications'),
            text: `${notificationsInProgress > 0 || this.newNotificationsCount > 0 ? '$(bell-dot)' : '$(bell)'}`,
            ariaLabel: localize('status.notifications', 'Notifications'),
            command: this.isNotificationsCenterVisible ? HIDE_NOTIFICATIONS_CENTER : SHOW_NOTIFICATIONS_CENTER,
            tooltip: this.getTooltip(notificationsInProgress),
            showBeak: this.isNotificationsCenterVisible
        };

        if (this.notificationService.getFilter() === NotificationsFilter.ERROR) {
            statusProperties = {
                ...statusProperties,
                text: `${notificationsInProgress > 0 || this.newNotificationsCount > 0 ? '$(bell-slash-dot)' : '$(bell-slash)'}`,
                ariaLabel: localize('status.doNotDisturb', 'Do Not Disturb'),
                tooltip: localize('status.doNotDisturbTooltip', 'Do Not Disturb Mode is Enabled')
            };
        }

        // For top-right position, hide the status bar bell entirely
        // (it is shown in the title bar instead via menu registration)
        const position = getNotificationsPosition(this.configurationService);
        if (position === NotificationsPosition.TOP_RIGHT) {
            this.notificationsCenterStatusItem.clear();
            this.currentAlignment = undefined;
            return;
        }

        const alignment =
            position === NotificationsPosition.BOTTOM_LEFT ? StatusbarAlignment.LEFT : StatusbarAlignment.RIGHT;
        if (this.notificationsCenterStatusItem.value && this.currentAlignment === alignment) {
            this.notificationsCenterStatusItem.value.update(statusProperties);
            return;
        }

        this.notificationsCenterStatusItem.clear();
        this.currentAlignment = alignment;
        this.notificationsCenterStatusItem.value = this.statusbarService.addEntry(
            statusProperties,
            'status.notifications',
            alignment,
            alignment === StatusbarAlignment.LEFT ? Number.MAX_SAFE_INTEGER : Number.NEGATIVE_INFINITY
        );
    }

    private getTooltip(notificationsInProgress: number): string {
        if (this.isNotificationsCenterVisible) {
            return localize('hideNotifications', 'Hide Notifications');
        }

        if (this.model.notifications.length === 0) {
            return localize('zeroNotifications', 'No Notifications');
        }

        if (notificationsInProgress === 0) {
            if (this.newNotificationsCount === 0) {
                return localize('noNotifications', 'No New Notifications');
            }

            if (this.newNotificationsCount === 1) {
                return localize('oneNotification', '1 New Notification');
            }

            return localize(
                { key: 'notifications', comment: ['{0} will be replaced by a number'] },
                '{0} New Notifications',
                this.newNotificationsCount
            );
        }

        if (this.newNotificationsCount === 0) {
            return localize(
                { key: 'noNotificationsWithProgress', comment: ['{0} will be replaced by a number'] },
                'No New Notifications ({0} in progress)',
                notificationsInProgress
            );
        }

        if (this.newNotificationsCount === 1) {
            return localize(
                { key: 'oneNotificationWithProgress', comment: ['{0} will be replaced by a number'] },
                '1 New Notification ({0} in progress)',
                notificationsInProgress
            );
        }

        return localize(
            { key: 'notificationsWithProgress', comment: ['{0} and {1} will be replaced by a number'] },
            '{0} New Notifications ({1} in progress)',
            this.newNotificationsCount,
            notificationsInProgress
        );
    }

    update(isCenterVisible: boolean, isToastsVisible: boolean): void {
        let updateNotificationsCenterStatusItem = false;

        if (this.isNotificationsCenterVisible !== isCenterVisible) {
            this.isNotificationsCenterVisible = isCenterVisible;
            this.newNotifications.clear(); // Showing the notification center resets the unread counter to 0
            updateNotificationsCenterStatusItem = true;
        }

        if (this.isNotificationsToastsVisible !== isToastsVisible) {
            this.isNotificationsToastsVisible = isToastsVisible;
            updateNotificationsCenterStatusItem = true;
        }

        // Update in status bar as needed
        if (updateNotificationsCenterStatusItem) {
            this.updateNotificationsCenterStatusItem();
        }
    }

    private updateStatusMessage(): void {
        this.statusMessage.clear();
        const item = this.model.statusMessage;
        if (!item) {
            return;
        }
        const { message, options } = item;
        const { showAfter = 0, hideAfter = 0 } = options ?? {};
        disposableTimeout(() => {
            const entry = this.statusbarService.addEntry(
                { name: localize('status.message', 'Status Message'), text: message, ariaLabel: message },
                'status.message',
                StatusbarAlignment.LEFT,
                Number.NEGATIVE_INFINITY /* last entry */
            );
            this.statusMessage.add(entry);
        }, showAfter, this.statusMessage);

        if (hideAfter > 0) {
            disposableTimeout(() => this.statusMessage.clear(), hideAfter, this.statusMessage);
        }
    }
}

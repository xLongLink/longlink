/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IAction, toAction } from '@vswork/core/common/actions.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import {
    AccessibleContentProvider,
    AccessibleViewProviderId,
    AccessibleViewType,
    IAccessibleViewService
} from '@vswork/platform/accessibility/browser/accessibleView.js';
import { IAccessibleViewImplementation } from '@vswork/platform/accessibility/browser/accessibleViewRegistry.js';
import {
    AccessibilitySignal,
    IAccessibilitySignalService
} from '@vswork/platform/accessibilitySignal/browser/accessibilitySignalService.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { IListService, WorkbenchList } from '@vswork/platform/list/browser/listService.js';
import { withSeverityPrefix } from '@vswork/platform/notification/common/notification.js';
import { NotificationText } from '@vswork/platform/notification/common/notificationMessage.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';

import { NotificationFocusedContext } from '@/vs/workbench/common/contextkeys.js';
import { INotificationViewItem, NotificationViewItemContentChangeKind } from '@/vs/workbench/common/notifications.js';
import {
    logNotificationAction,
    logNotificationInteraction,
    logNotificationShown
} from '@/vs/workbench/common/notificationTelemetry.js';
import { getNotificationFromContext } from '@/vs/workbench/browser/parts/notifications/notificationsCommands.js';

export class NotificationAccessibleView implements IAccessibleViewImplementation {
    readonly priority = 90;
    readonly name = 'notifications';
    readonly when = NotificationFocusedContext;
    readonly type = AccessibleViewType.View;
    getProvider(accessor: ServicesAccessor) {
        const accessibleViewService = accessor.get(IAccessibleViewService);
        const listService = accessor.get(IListService);
        const commandService = accessor.get(ICommandService);
        const accessibilitySignalService = accessor.get(IAccessibilitySignalService);
        const openerService = accessor.get(IOpenerService);
        const telemetryService = accessor.get(ITelemetryService);

        function getProvider() {
            const initialNotification = getNotificationFromContext(listService);
            if (!initialNotification) {
                return;
            }
            let notification = initialNotification;
            commandService.executeCommand('notifications.showList')?.catch(onUnexpectedError);
            let notificationIndex: number | undefined;
            const list = listService.lastFocusedList;
            if (list instanceof WorkbenchList) {
                notificationIndex = list.indexOf(notification);
            }
            if (notificationIndex === undefined) {
                return;
            }

            function focusList(): void {
                commandService.executeCommand('notifications.showList')?.catch(onUnexpectedError);
                if (list && notificationIndex !== undefined) {
                    list.domFocus();
                    try {
                        list.setFocus([notificationIndex]);
                    } catch {
                        // The notification may have closed.
                    }
                }
            }

            function getContentForNotification(): string {
                const message = notification.message.original.toString();
                return withSeverityPrefix(
                    notification.source
                        ? localize('notification.accessibleViewSrc', '{0} Source: {1}', message, notification.source)
                        : message,
                    notification.severity
                );
            }
            let content = getContentForNotification();
            if (!content) {
                return;
            }
            const resources = new DisposableStore();
            const onDidChangeContent = resources.add(new Emitter<void>());
            let notificationListeners: DisposableStore | undefined;

            function updateContent(): void {
                content = getContentForNotification();
                provider.actions = getActionsFromNotification(
                    notification,
                    accessibilitySignalService,
                    openerService,
                    telemetryService
                );
            }

            function listenToNotification(): void {
                if (!notificationListeners || notificationListeners.isDisposed) {
                    return;
                }
                notificationListeners.clear();
                notificationListeners.add(Event.once(notification.onDidClose)(() => accessibleViewService.next()));
                notificationListeners.add(
                    notification.onDidChangeContent((event) => {
                        if (
                            event.kind === NotificationViewItemContentChangeKind.MESSAGE ||
                            event.kind === NotificationViewItemContentChangeKind.ACTIONS ||
                            event.kind === NotificationViewItemContentChangeKind.SEVERITY
                        ) {
                            updateContent();
                            onDidChangeContent.fire();
                        }
                    })
                );
            }

            function updateNotification(): string | undefined {
                const focusedNotification = getNotificationFromContext(listService);
                if (!focusedNotification) {
                    return;
                }
                notification = focusedNotification;
                if (list instanceof WorkbenchList) {
                    notificationIndex = list.indexOf(notification);
                }
                updateContent();
                listenToNotification();
                logNotificationShown(telemetryService, notification, 'accessibleView');
                return content;
            }

            const provider = new AccessibleContentProvider(
                AccessibleViewProviderId.Notification,
                { type: AccessibleViewType.View },
                () => content,
                () => focusList(),
                'accessibility.verbosity.notification',
                () => {
                    notificationListeners?.dispose();
                    notificationListeners = new DisposableStore();
                    updateContent();
                    listenToNotification();
                    logNotificationShown(telemetryService, notification, 'accessibleView');
                    return notificationListeners;
                },
                getActionsFromNotification(notification, accessibilitySignalService, openerService, telemetryService),
                () => {
                    if (!list) {
                        return;
                    }
                    focusList();
                    list.focusNext();
                    return updateNotification();
                },
                () => {
                    if (!list) {
                        return;
                    }
                    focusList();
                    list.focusPrevious();
                    return updateNotification();
                },
                onDidChangeContent.event
            );
            provider.onDispose = () => {
                notificationListeners?.dispose();
                resources.dispose();
            };
            return provider;
        }
        return getProvider();
    }
}

function getActionsFromNotification(
    notification: INotificationViewItem,
    accessibilitySignalService: IAccessibilitySignalService,
    openerService: IOpenerService,
    telemetryService: ITelemetryService
): IAction[] {
    const actions = [...(notification.actions?.primary ?? []), ...(notification.actions?.secondary ?? [])].map(
        (action) =>
            toAction({
                id: action.id,
                label: action.label,
                tooltip: action.tooltip,
                enabled: action.enabled,
                checked: action.checked,
                class: ThemeIcon.asClassName(Codicon.bell),
                run: () => {
                    logNotificationAction(telemetryService, notification, action, 'accessibleView');
                    const result = action.run();
                    notification.close();
                    return result;
                }
            })
    );
    const manageExtension = actions.find((a) => a.label.includes('Manage Extension'));
    if (manageExtension) {
        manageExtension.class = ThemeIcon.asClassName(Codicon.gear);
    }
    const nodes =
        notification.message.original instanceof NotificationText
            ? notification.message.original.nodes
            : notification.message.linkedText.nodes;
    for (const [index, node] of nodes.entries()) {
        if (typeof node !== 'string') {
            actions.push(
                toAction({
                    id: `notification.link.${index}`,
                    label: node.label,
                    tooltip: node.title || node.href,
                    class: ThemeIcon.asClassName(Codicon.link),
                    run: () => {
                        logNotificationInteraction(telemetryService, notification, 'link', 'accessibleView');
                        return openerService.open(URI.parse(node.href), { allowCommands: true });
                    }
                })
            );
        }
    }
    actions.push({
        id: 'clearNotification',
        label: localize('clearNotification', 'Clear Notification'),
        tooltip: localize('clearNotification', 'Clear Notification'),
        run: () => {
            logNotificationInteraction(telemetryService, notification, 'dismiss', 'accessibleView');
            notification.close();
            accessibilitySignalService.playSignal(AccessibilitySignal.clear)?.catch(onUnexpectedError);
        },
        enabled: true,
        class: ThemeIcon.asClassName(Codicon.clearAll)
    });
    return actions;
}

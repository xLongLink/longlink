/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/tests/editor/core/common/utils.js';
import { workbenchInstantiationService } from '@web/tests/editor/workbench/browser/workbenchTestServices.js';

import { Dimension, getWindow } from '@/base/browser/dom.js';
import { toAction } from '@/base/common/actions.js';
import { asPromise } from '@/base/common/async.js';
import { Event } from '@/base/common/event.js';
import { DisposableStore, toDisposable } from '@/base/common/lifecycle.js';
import { IClipboardService } from '@/platform/clipboard/common/clipboardService.js';
import { CommandsRegistry, ICommandService } from '@/platform/commands/common/commands.js';
import { IContextMenuService } from '@/platform/contextview/browser/contextView.js';
import { IListService } from '@/platform/list/browser/listService.js';
import {
    INotificationService,
    IPromptChoiceWithMenu,
    NotificationPriority,
    NotificationsFilter,
    Severity
} from '@/platform/notification/common/notification.js';
import { NotificationText } from '@/platform/notification/common/notificationMessage.js';
import { IOpenerService } from '@/platform/opener/common/opener.js';
import { InMemoryStorageService, StorageScope, StorageTarget } from '@/platform/storage/common/storage.js';
import { NotificationsCenter } from '@/ui/workbench/parts/notifications/notificationsCenter.js';
import { NotificationsToasts } from '@/ui/workbench/parts/notifications/notificationsToasts.js';
import { ClearNotificationAction } from '@/workbench/browser/parts/notifications/notificationsActions.js';
import {
    ACCEPT_PRIMARY_ACTION_NOTIFICATION,
    CLEAR_ALL_NOTIFICATIONS,
    CLEAR_NOTIFICATION,
    COLLAPSE_NOTIFICATION,
    EXPAND_NOTIFICATION,
    NotificationActionRunner,
    registerNotificationCommands
} from '@/workbench/browser/parts/notifications/notificationsCommands.js';
import { ChoiceAction } from '@/workbench/common/notifications.js';
import { NotificationService } from '@/workbench/services/notification/common/notificationService.js';

suite('Notification interactions', () => {
    suiteSetup(async () => {
        const warmup = new DisposableStore();
        try {
            const ui = await createUI(warmup);
            ui.notifications.notify({ severity: Severity.Error, message: 'Warmup' });
            await ui.render();
        } finally {
            warmup.dispose();
        }
    });

    const store = ensureNoDisposablesAreLeakedInTestSuite();

    async function createUI(resources = store) {
        const container = document.createElement('div');
        container.classList.add('monaco-workbench');
        container.style.cssText = 'position: fixed; inset: 0;';
        document.body.appendChild(container);
        resources.add(toDisposable(() => container.remove()));
        const targetWindow = getWindow(container);
        const instantiation = workbenchInstantiationService(undefined, resources);
        const storage = resources.add(new InMemoryStorageService());
        const notifications = resources.add(new NotificationService(storage));
        resources.add(
            toDisposable(() => {
                for (const item of [...notifications.model.notifications]) {
                    item.close();
                }
            })
        );
        const menus: Parameters<IContextMenuService['showContextMenu']>[0][] = [];
        const lists: NonNullable<IListService['lastFocusedList']>[] = [];
        instantiation.stub(INotificationService, notifications);
        const listService = {
            get lastFocusedList() {
                return lists.at(-1);
            },
            register: (list: NonNullable<IListService['lastFocusedList']>) => {
                lists.push(list);
                return toDisposable(() => lists.splice(lists.indexOf(list), 1));
            }
        };
        instantiation.stub(IListService, listService);
        instantiation.stub(IContextMenuService, {
            onDidShowContextMenu: Event.None,
            onDidHideContextMenu: Event.None,
            showContextMenu: (delegate) => menus.push(delegate)
        });
        const center = resources.add(instantiation.createInstance(NotificationsCenter, container, notifications.model));
        const toasts = resources.add(instantiation.createInstance(NotificationsToasts, container, notifications.model));
        resources.add(center.onDidChangeVisibility(() => toasts.update(center.isVisible)));
        resources.add(registerNotificationCommands(center, toasts, notifications.model));
        const execute = (id: string, ...args: unknown[]) => {
            const command = CommandsRegistry.getCommand(id);
            assert.ok(command, id);
            return instantiation.invokeFunction((accessor) => command.handler(accessor, ...args));
        };
        instantiation.stub(ICommandService, {
            executeCommand: async (id: string, ...args: unknown[]) => {
                await execute(id, ...args);
                return undefined;
            }
        });
        const dimensions = new Dimension(targetWindow.innerWidth, targetWindow.innerHeight);
        toasts.layout(dimensions);
        center.layout(dimensions);
        await Promise.resolve();

        return {
            container,
            instantiation,
            notifications,
            storage,
            center,
            toasts,
            execute,
            dimensions,
            menus,
            render: async () => {
                await new Promise<void>((resolve) => {
                    targetWindow.requestAnimationFrame(() => resolve());
                });
                await new Promise<void>((resolve) => {
                    targetWindow.requestAnimationFrame(() => resolve());
                });
            }
        };
    }

    test('a notification removed before the rendering frame does not appear as a toast', async () => {
        const ui = await createUI();
        const handle = ui.notifications.notify({ severity: Severity.Info, message: 'Short-lived' });
        handle.close();
        await ui.render();
        assert.strictEqual(ui.container.querySelector('.notification-toast'), null);
    });

    test('a notification added to an initially empty center can be read and cleared', async () => {
        const ui = await createUI();
        ui.center.show();
        await ui.render();
        ui.notifications.notify({ severity: Severity.Info, message: 'Arrived while open' });
        await ui.render();
        ui.center.layout(ui.dimensions);
        await ui.render();
        assert.ok(ui.container.textContent?.includes('Arrived while open'));
        await ui.execute(CLEAR_NOTIFICATION, ui.notifications.model.notifications[0]);
        assert.strictEqual(ui.notifications.model.notifications.length, 0);
    });

    test('DND, silent and never-show-again notifications are omitted from toasts', async () => {
        const ui = await createUI();
        ui.storage.store('neverAgain', true, StorageScope.APPLICATION, StorageTarget.USER);
        ui.notifications.notify({
            severity: Severity.Info,
            message: 'Never shown',
            neverShowAgain: { id: 'neverAgain' }
        });
        ui.notifications.setFilter(NotificationsFilter.ERROR);
        ui.notifications.notify({ severity: Severity.Info, message: 'DND' });
        ui.notifications.notify({ severity: Severity.Error, message: 'Silent', priority: NotificationPriority.SILENT });
        await ui.render();
        assert.strictEqual(ui.container.querySelector('.notification-toast'), null);
        ui.center.show();
        await ui.render();
        assert.ok(ui.container.textContent?.includes('DND'));
        assert.ok(ui.container.textContent?.includes('Silent'));
        assert.ok(!ui.container.textContent?.includes('Never shown'));
    });

    test('toast measurement, repeated layout, updates, dedup and center re-show keep one row per notification', async () => {
        const ui = await createUI();
        ui.toasts.layout(new Dimension(ui.dimensions.width, 1));
        for (let index = 0; index < 3; index++) {
            ui.notifications.notify({
                severity: Severity.Error,
                message: `Notice ${index}`,
                id: `dedup${index}`,
                sticky: true
            });
        }
        await ui.render();
        ui.toasts.layout(ui.dimensions);
        await ui.render();
        ui.notifications.model.notifications[0].updateMessage('Updated content');
        ui.toasts.layout(ui.dimensions);
        await ui.render();
        ui.notifications.notify({ severity: Severity.Error, message: 'Notice 2', id: 'dedup2', sticky: true });
        await ui.render();
        ui.center.show();
        await ui.render();
        ui.center.hide();
        ui.center.show();
        await ui.render();
        assert.strictEqual(ui.notifications.model.notifications.length, 3);
        assert.strictEqual(ui.container.querySelectorAll('.notifications-center .notification-list-item').length, 3);
    });
    test('mouse and keyboard primary buttons each produce one invocation', async () => {
        const ui = await createUI();
        let invoked = 0;
        ui.notifications.prompt(
            Severity.Info,
            'Prompt',
            [{ label: 'Continue', keepOpen: true, run: () => invoked++ }],
            { priority: NotificationPriority.SILENT }
        );
        ui.center.show();
        await ui.render();
        const button = ui.container.querySelector<HTMLElement>(
            '.notification-list-item-buttons-container .monaco-button'
        );
        assert.ok(button);
        button.click();
        button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true }));
        await Promise.resolve();
        assert.strictEqual(invoked, 2);
    });

    test('secondary menu actions retain the notification context', async () => {
        const ui = await createUI();
        let invoked = 0;
        const secondary = toAction({ id: 'reload', label: 'Reload', run: () => invoked++ });
        ui.notifications.notify({
            severity: Severity.Info,
            message: 'Notice',
            actions: { secondary: [secondary] },
            priority: NotificationPriority.SILENT
        });
        const item = ui.notifications.model.notifications[0];
        ui.center.show();
        await ui.render();
        const gear = ui.container.querySelector<HTMLElement>('.codicon-notifications-configure');
        assert.ok(gear);
        gear.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
        const menu = ui.menus.at(-1);
        assert.ok(menu);
        assert.ok(menu.getActions?.().includes(secondary));
        assert.strictEqual(menu.getActionsContext?.(), item);
        await menu.actionRunner!.run(secondary, menu.getActionsContext?.());
        assert.strictEqual(invoked, 1);
    });

    test('primary dropdown choices and the wrapped primary action each produce only one contextual invocation', async () => {
        const ui = await createUI();
        const invoked: string[] = [];
        const choices: IPromptChoiceWithMenu[] = [
            {
                label: 'Continue',
                isSecondary: false,
                run: () => invoked.push('primary'),
                menu: [{ label: 'Decline', keepOpen: true, run: () => invoked.push('menu') }]
            }
        ];
        ui.notifications.prompt(Severity.Info, 'Prompt', choices, { priority: NotificationPriority.SILENT });
        const action = ui.notifications.model.notifications[0].actions!.primary![0];
        assert.ok(action instanceof ChoiceAction);
        for (const choice of action.menu!) {
            store.add(choice);
        }
        ui.center.show();
        await ui.render();
        ui.container.querySelector<HTMLElement>('.monaco-dropdown-button')!.click();
        const menu = ui.menus.at(-1)!;
        const actions = menu.getActions!();
        await menu.actionRunner!.run(actions[1]);
        await menu.actionRunner!.run(actions[0]);
        assert.deepStrictEqual(invoked, ['menu', 'primary']);
    });

    test('keyboard links and context-menu copy open and copy the message', async () => {
        const ui = await createUI();
        let opened = 0;
        let copied = '';
        ui.instantiation.stub(IClipboardService, {
            writeText: async (text) => {
                copied = text;
            }
        });
        ui.instantiation.stub(IOpenerService, {
            open: () =>
                asPromise(() => {
                    opened++;
                    return true;
                })
        });
        ui.notifications.notify({
            severity: Severity.Info,
            message: NotificationText.link('private link', 'https://private.example/path'),
            priority: NotificationPriority.SILENT
        });
        ui.center.show();
        await ui.render();
        ui.container
            .querySelector<HTMLElement>('.notification-list-item-message a')!
            .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true }));
        ui.container
            .querySelector<HTMLElement>('.notification-list-item')!
            .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, button: 2 }));
        const menu = ui.menus.at(-1)!;
        await menu.actionRunner!.run(menu.getActions!()[0], menu.getActionsContext?.());
        assert.strictEqual(opened, 1);
        assert.ok(copied.includes('private link'));
    });

    test('keyboard, double-click and toolbar command paths distinguish user expansion and dismissal', async () => {
        const ui = await createUI();
        ui.notifications.notify({
            severity: Severity.Info,
            message: 'Notice',
            source: 'Source',
            priority: NotificationPriority.SILENT
        });
        const item = ui.notifications.model.notifications[0];
        ui.center.show();
        await ui.render();
        await ui.execute(EXPAND_NOTIFICATION, item);
        await ui.execute(EXPAND_NOTIFICATION, item);
        assert.ok(item.expanded);
        await ui.execute(COLLAPSE_NOTIFICATION, item);
        assert.ok(!item.expanded);
        ui.container
            .querySelector<HTMLElement>('.notification-list-item')!
            .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        assert.ok(item.expanded);
        await ui.execute('notification.toggle');
        assert.ok(!item.expanded);
        const runner = store.add(ui.instantiation.createInstance(NotificationActionRunner));
        const clear = store.add(
            ui.instantiation.createInstance(
                ClearNotificationAction,
                ClearNotificationAction.ID,
                ClearNotificationAction.LABEL
            )
        );
        await runner.run(clear, item);
        assert.strictEqual(ui.notifications.model.notifications.length, 0);
    });

    test('keyboard acceptance and middle-click clear leave active progress intact', async () => {
        const ui = await createUI();
        let invoked = 0;
        ui.notifications.prompt(Severity.Info, 'Prompt', [{ label: 'Continue', run: () => invoked++ }], {
            priority: NotificationPriority.SILENT
        });
        ui.center.show();
        await ui.render();
        await ui.execute(ACCEPT_PRIMARY_ACTION_NOTIFICATION);
        const automatic = ui.notifications.notify({
            severity: Severity.Info,
            message: 'Automatic',
            priority: NotificationPriority.SILENT
        });
        automatic.close();
        ui.notifications.notify({
            severity: Severity.Info,
            message: 'Middle click',
            priority: NotificationPriority.SILENT
        });
        ui.center.show();
        await ui.render();
        ui.container
            .querySelector<HTMLElement>('.notification-list-item')!
            .dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 1 }));
        ui.notifications.notify({
            severity: Severity.Info,
            message: 'Running',
            progress: { infinite: true },
            priority: NotificationPriority.SILENT
        });
        await ui.execute(CLEAR_NOTIFICATION, ui.notifications.model.notifications[0]);
        assert.strictEqual(invoked, 1);
        assert.deepStrictEqual(
            ui.notifications.model.notifications.map((item) => item.message.raw),
            ['Running']
        );
    });

    test('clear-all removes unseen and completed items while keeping active progress', async () => {
        const ui = await createUI();
        ui.notifications.notify({ severity: Severity.Info, message: 'Visible', priority: NotificationPriority.SILENT });
        ui.center.show();
        await ui.render();
        ui.center.hide();
        ui.notifications.notify({ severity: Severity.Info, message: 'Unseen', priority: NotificationPriority.SILENT });
        const completed = ui.notifications.notify({
            severity: Severity.Info,
            message: 'Completed',
            progress: { infinite: true },
            priority: NotificationPriority.SILENT
        });
        completed.progress.done();
        ui.notifications.notify({
            severity: Severity.Info,
            message: 'Active',
            progress: { infinite: true },
            priority: NotificationPriority.SILENT
        });
        await ui.execute(CLEAR_ALL_NOTIFICATIONS);
        assert.deepStrictEqual(
            ui.notifications.model.notifications.map((item) => item.message.raw),
            ['Active']
        );
    });

    test('throwing actions show an error notification', async () => {
        const ui = await createUI();
        const action = toAction({
            id: 'private command',
            label: 'Private button',
            run: () => {
                throw new Error('private failure');
            }
        });
        ui.notifications.notify({
            severity: Severity.Info,
            message: 'Notice',
            actions: { primary: [action] },
            priority: NotificationPriority.SILENT
        });
        const item = ui.notifications.model.notifications[0];
        const runner = store.add(ui.instantiation.createInstance(NotificationActionRunner));
        await runner.run(action, item);
        assert.strictEqual(ui.notifications.model.notifications[0].severity, Severity.Error);
    });
});

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { mock } from '@web/tests/editor/core/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/tests/editor/core/common/utils.js';
import { runWithFakedTimers } from '@web/tests/editor/core/common/virtualScheduling/index.js';

import { DeferredPromise, timeout } from '@/base/common/async.js';
import { Disposable, toDisposable } from '@/base/common/lifecycle.js';
import { IKeybindingService } from '@/platform/keybinding/common/keybinding.js';
import { ILayoutService } from '@/platform/layout/browser/layoutService.js';
import { INotificationService } from '@/platform/notification/common/notification.js';
import { legacyExtensionLinkParsing } from '@/platform/notification/common/notificationLegacy.js';
import { NotificationText } from '@/platform/notification/common/notificationMessage.js';
import {
    IProgress,
    IProgressIndicator,
    IProgressRunner,
    IProgressStep,
    ProgressLocation
} from '@/platform/progress/common/progress.js';
import { InMemoryStorageService } from '@/platform/storage/common/storage.js';
import { NotificationActionRunner } from '@/workbench/browser/parts/notifications/notificationsCommands.js';
import { IViewDescriptor, IViewDescriptorService } from '@/workbench/common/views.js';
import { IActivityService } from '@/workbench/services/activity/common/activity.js';
import { IHostService } from '@/workbench/services/host/browser/host.js';
import { NotificationService } from '@/workbench/services/notification/common/notificationService.js';
import { IPaneCompositePartService } from '@/workbench/services/panecomposite/browser/panecomposite.js';
import { ProgressService } from '@/workbench/services/progress/browser/progressService.js';
import {
    IStatusbarEntry,
    IStatusbarEntryAccessor,
    IStatusbarService
} from '@/workbench/services/statusbar/browser/statusbar.js';
import { IUserActivityService } from '@/workbench/services/userActivity/common/userActivityService.js';
import { IViewsService } from '@/workbench/services/views/common/viewsService.js';

suite('ProgressService notification messages', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    function createServices() {
        const notifications = store.add(new NotificationService(store.add(new InMemoryStorageService())));
        store.add(
            toDisposable(() => {
                for (const notification of [...notifications.model.notifications]) {
                    notification.close();
                }
            })
        );
        const statusEntries: IStatusbarEntry[] = [];
        const progressService = store.add(
            new ProgressService(
                new (class extends mock<IActivityService>() {})(),
                new (class extends mock<IPaneCompositePartService>() {})(),
                new (class extends mock<IViewDescriptorService>() {})(),
                new (class extends mock<IViewsService>() {})(),
                notifications,
                new (class extends mock<IStatusbarService>() {
                    override addEntry(entry: IStatusbarEntry): IStatusbarEntryAccessor {
                        statusEntries.push(entry);
                        return new (class extends mock<IStatusbarEntryAccessor>() {
                            override update(value: IStatusbarEntry): void {
                                statusEntries.push(value);
                            }
                            override dispose(): void {}
                        })();
                    }
                })(),
                new (class extends mock<ILayoutService>() {})(),
                new (class extends mock<IKeybindingService>() {})(),
                new (class extends mock<IUserActivityService>() {
                    override markActive() {
                        return Disposable.None;
                    }
                })(),
                new (class extends mock<IHostService>() {})()
            )
        );
        const actionRunner = store.add(new NotificationActionRunner(notifications));
        return { notifications, progressService, statusEntries, actionRunner };
    }

    for (const cancel of [false, true]) {
        test(`${cancel ? 'explicit cancellation' : 'automatic completion'} of cancellable progress`, () =>
            runWithFakedTimers({}, async () => {
                const { notifications, progressService, actionRunner } = createServices();
                const deferred = new DeferredPromise<void>();
                let cancellations = 0;
                const promise = progressService.withProgress(
                    {
                        location: ProgressLocation.Notification,
                        title: 'private server name',
                        cancellable: 'Private cancellation label'
                    },
                    () => deferred.p,
                    () => {
                        cancellations++;
                        void deferred.complete();
                    }
                );
                const item = notifications.model.notifications[0];
                assert.ok(item.hasActiveProgress);
                assert.strictEqual(item.actions!.primary![0].label, 'Private cancellation label');
                if (cancel) {
                    await actionRunner.run(item.actions!.primary![0], item);
                } else {
                    await deferred.complete();
                }
                await promise;
                await timeout(1000);
                assert.strictEqual(cancellations, cancel ? 1 : 0);
                assert.strictEqual(notifications.model.notifications.length, 0);
            }));
    }

    test('delayed progress that completes before its delay never creates a notification', () =>
        runWithFakedTimers({}, async () => {
            const { notifications, progressService } = createServices();
            const options = {
                location: ProgressLocation.Notification,
                title: 'Private repository',
                delay: 500,
                cancellable: true
            };
            let changed = false;
            store.add(
                notifications.model.onDidChangeNotification(() => {
                    changed = true;
                })
            );
            const promise = progressService.withProgress(options, () => timeout(100));
            await promise;
            await timeout(500);
            assert.strictEqual(changed, false);
        }));

    test('delayed Window progress updates the fallback notification', () =>
        runWithFakedTimers({}, async () => {
            const { notifications, progressService } = createServices();
            const deferred = new DeferredPromise<void>();
            let reporter: IProgress<IProgressStep> | undefined;
            const promise = progressService.withProgress(
                { location: ProgressLocation.Window, title: 'private title', cancellable: true },
                (progress) => {
                    reporter = progress;
                    return deferred.p;
                }
            );
            await timeout(100);
            const beforeDelay = notifications.model.notifications.length;
            reporter!.report({ message: 'private report', increment: 20 });
            await timeout(100);
            const item = notifications.model.notifications[0];
            reporter!.report({ message: 'another private report', increment: 30 });
            assert.ok(item.message.raw.includes('another private report'));
            await deferred.complete();
            await promise;
            await timeout(1000);
            assert.strictEqual(beforeDelay, 0);
            assert.strictEqual(notifications.model.notifications.length, 0);
        }));

    test('keeps core progress titles and updates literal', () =>
        runWithFakedTimers({}, async () => {
            const { notifications, progressService } = createServices();
            const deferred = new DeferredPromise<void>();
            const title = 'README.md [Open](command:unexpected)';
            const message = '[Help](https://example.com)';
            let progress: IProgress<IProgressStep> | undefined;
            const promise = progressService.withProgress(
                { location: ProgressLocation.Notification, title },
                (reporter) => {
                    progress = reporter;
                    return deferred.p;
                }
            );
            const notification = notifications.model.notifications[0];
            const initial = notification.message.linkedText.nodes;
            progress!.report({ message });
            const updated = notification.message.linkedText.nodes;
            await deferred.complete();
            await promise;
            await timeout(1000);

            assert.deepStrictEqual({ initial, updated }, { initial: [title], updated: [`${title}: ${message}`] });
        }));

    test('preserves structured titles without trusting progress text or later updates', () =>
        runWithFakedTimers({}, async () => {
            const { notifications, progressService, statusEntries } = createServices();
            const deferred = new DeferredPromise<void>();
            const link = { label: 'Show Logs', href: 'command:showLogs' };
            const message = '[Open](command:unexpected)';
            let progress: IProgress<IProgressStep> | undefined;
            const promise = progressService.withProgress(
                { location: ProgressLocation.Notification, title: NotificationText.link(link.label, link.href) },
                (reporter) => {
                    progress = reporter;
                    return deferred.p;
                }
            );
            const notification = notifications.model.notifications[0];
            progress!.report({ message });
            const literalUpdate = notification.message.linkedText.nodes;
            notification.updateVisibility(true);
            notification.updateVisibility(false);
            await timeout(200);
            const statusText = statusEntries.at(-1)?.text;

            progress!.report({ message: NotificationText.link('Details', 'command:showDetails') });
            const structuredUpdate = notification.message.linkedText.nodes;
            progress!.report({ message: 'Details' });
            const plainUpdate = notification.message.linkedText.nodes;
            await deferred.complete();
            await promise;
            await timeout(1000);

            assert.deepStrictEqual(
                { literalUpdate, statusText, structuredUpdate, plainUpdate },
                {
                    literalUpdate: [link, `: ${message}`],
                    statusText: `Show Logs: ${message}`,
                    structuredUpdate: [link, ': ', { label: 'Details', href: 'command:showDetails' }],
                    plainUpdate: [link, ': Details']
                }
            );
        }));

    test('preserves legacy extension progress links and status-bar text', () =>
        runWithFakedTimers({}, async () => {
            const { notifications, progressService, statusEntries } = createServices();
            const deferred = new DeferredPromise<void>();
            const title = '[Show Logs](command:python.viewOutput)';
            const message = '[Check details](command:java.show.server.task.status)';
            let progress: IProgress<IProgressStep> | undefined;
            const promise = progressService.withProgress(
                { location: ProgressLocation.Notification, title, legacyExtensionLinkParsing },
                (reporter) => {
                    progress = reporter;
                    return deferred.p;
                }
            );
            const notification = notifications.model.notifications[0];
            progress!.report({ message });
            const raw = notification.message.raw;
            const nodes = notification.message.linkedText.nodes;
            notification.updateVisibility(true);
            notification.updateVisibility(false);
            await timeout(200);
            const statusText = statusEntries.at(-1)?.text;
            await deferred.complete();
            await promise;
            await timeout(1000);

            assert.deepStrictEqual(
                { raw, nodes, statusText },
                {
                    raw: `${title}: ${message}`,
                    nodes: [
                        { label: 'Show Logs', href: 'command:python.viewOutput' },
                        ': ',
                        { label: 'Check details', href: 'command:java.show.server.task.status' }
                    ],
                    statusText: 'Show Logs: Check details'
                }
            );
        }));
});

suite('ProgressService view progress', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('shows progress that the task reports before it returns', async () => {
        const calls: string[] = [];
        const progressIndicator = new (class extends mock<IProgressIndicator>() {
            override show(total: true | number): IProgressRunner {
                calls.push(`show ${total}`);
                return {
                    total: () => {},
                    worked: (value) => calls.push(`worked ${value}`),
                    done: () => calls.push('done')
                };
            }
            override async showWhile(promise: Promise<unknown>): Promise<void> {
                calls.push('showWhile');
                await promise;
            }
        })();
        const progressService = store.add(
            new ProgressService(
                new (class extends mock<IActivityService>() {})(),
                new (class extends mock<IPaneCompositePartService>() {})(),
                new (class extends mock<IViewDescriptorService>() {
                    override getViewContainerById() {
                        return null;
                    }
                    override getViewDescriptorById() {
                        return new (mock<IViewDescriptor>())();
                    }
                    override getViewContainerByViewId() {
                        return null;
                    }
                })(),
                new (class extends mock<IViewsService>() {
                    override getViewProgressIndicator() {
                        return progressIndicator;
                    }
                })(),
                new (class extends mock<INotificationService>() {})(),
                new (class extends mock<IStatusbarService>() {})(),
                new (class extends mock<ILayoutService>() {})(),
                new (class extends mock<IKeybindingService>() {})(),
                new (class extends mock<IUserActivityService>() {
                    override markActive() {
                        return Disposable.None;
                    }
                })(),
                new (class extends mock<IHostService>() {})()
            )
        );

        await progressService.withProgress({ location: 'test.view' }, async (progress) => {
            progress.report({ increment: 10, total: 100 });
            await timeout(0);
            progress.report({ increment: 20 });
        });
        await timeout(0);

        assert.deepStrictEqual(calls, ['showWhile', 'show 100', 'worked 10', 'worked 20', 'done']);
    });
});

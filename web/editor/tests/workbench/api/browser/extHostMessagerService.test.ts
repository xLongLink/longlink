/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Event } from '@vswork/core/common/event.js';
import { Disposable, DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';
import { LinkedTextNode } from '@vswork/core/common/linkedText.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IDialogService, IPrompt, IPromptButton } from '@vswork/platform/dialogs/common/dialogs.js';
import { ExtensionIdentifier, IExtensionDescription } from '@vswork/platform/extensions/common/extensions.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import {
    INotification,
    INotificationHandle,
    INotificationService,
    INotificationSource,
    INotificationSourceFilter,
    IPromptChoice,
    IPromptOptions,
    IStatusHandle,
    IStatusMessageOptions,
    NoOpNotification,
    NotificationsFilter,
    Severity
} from '@vswork/platform/notification/common/notification.js';
import { InMemoryStorageService } from '@vswork/platform/storage/common/storage.js';
import { TestDialogService } from '@vswork/platform/tests/dialogs/common/testDialogService.js';

import { MainThreadMessageService } from '../../../../../src/vs/workbench/api/browser/mainThreadMessageService.js';
import { MainThreadMessageServiceShape } from '../../../../../src/vs/workbench/api/common/extHost.protocol.js';
import { ExtHostMessageService } from '../../../../../src/vs/workbench/api/common/extHostMessageService.js';
import { NotificationActionRunner } from '../../../../../src/vs/workbench/browser/parts/notifications/notificationsCommands.js';
import { NotificationViewItem } from '../../../../../src/vs/workbench/common/notifications.js';
import { logNotificationShown } from '../../../../../src/vs/workbench/common/notificationTelemetry.js';
import { nullExtensionDescription } from '../../../../../src/vs/workbench/services/extensions/common/extensions.js';
import { NotificationService } from '../../../../../src/vs/workbench/services/notification/common/notificationService.js';
import { TestNotificationTelemetryService } from '../../common/testNotificationTelemetry.js';
import { TestExtensionService } from '../../common/workbenchTestServices.js';
import { SingleProxyRPCProtocol } from '../common/testRPCProtocol.js';

const emptyCommandService: ICommandService = {
    _serviceBrand: undefined,
    onWillExecuteCommand: () => Disposable.None,
    onDidExecuteCommand: () => Disposable.None,
    executeCommand: (_commandId: string, ..._args: unknown[]) => {
        return Promise.resolve(undefined);
    }
};

const emptyNotificationService = new (class implements INotificationService {
    declare readonly _serviceBrand: undefined;
    readonly onDidChangeFilter: Event<void> = Event.None;
    notify(..._args: unknown[]): never {
        throw new Error('not implemented');
    }
    info(..._args: unknown[]): never {
        throw new Error('not implemented');
    }
    warn(..._args: unknown[]): never {
        throw new Error('not implemented');
    }
    error(..._args: unknown[]): never {
        throw new Error('not implemented');
    }
    prompt(
        _severity: Severity,
        _message: string,
        _choices: IPromptChoice[],
        _options?: IPromptOptions
    ): INotificationHandle {
        throw new Error('not implemented');
    }
    status(_message: string | Error, _options?: IStatusMessageOptions): IStatusHandle {
        return { close: () => {} };
    }
    setFilter(): void {
        throw new Error('not implemented');
    }
    getFilter(_source?: INotificationSource): NotificationsFilter {
        throw new Error('not implemented');
    }
    getFilters(): INotificationSourceFilter[] {
        throw new Error('not implemented');
    }
    removeFilter(_sourceId: string): void {
        throw new Error('not implemented');
    }
})();

class EmptyNotificationService implements INotificationService {
    declare readonly _serviceBrand: undefined;
    filter: boolean = false;
    constructor(private withNotify: (notification: INotification) => void) {}

    readonly onDidChangeFilter: Event<void> = Event.None;
    notify(notification: INotification): INotificationHandle {
        this.withNotify(notification);

        return new NoOpNotification();
    }
    info(_message: unknown): void {
        throw new Error('Method not implemented.');
    }
    warn(_message: unknown): void {
        throw new Error('Method not implemented.');
    }
    error(_message: unknown): void {
        throw new Error('Method not implemented.');
    }
    prompt(
        _severity: Severity,
        _message: string,
        _choices: IPromptChoice[],
        _options?: IPromptOptions
    ): INotificationHandle {
        throw new Error('Method not implemented');
    }
    status(_message: string, _options?: IStatusMessageOptions): IStatusHandle {
        return { close: () => {} };
    }
    setFilter(): void {
        throw new Error('Method not implemented.');
    }
    getFilter(_source?: INotificationSource): NotificationsFilter {
        throw new Error('Method not implemented.');
    }
    getFilters(): INotificationSourceFilter[] {
        throw new Error('Method not implemented.');
    }
    removeFilter(_sourceId: string): void {
        throw new Error('Method not implemented.');
    }
}

suite('ExtHostMessageService', function () {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    suite('notification telemetry', () => {
        test('requires the notification telemetry proposal before forwarding an ID', () => {
            const service = new ExtHostMessageService(
                SingleProxyRPCProtocol(new (class extends mock<MainThreadMessageServiceShape>() {})()),
                store.add(new NullLogService())
            );
            assert.throws(
                () =>
                    service.showMessage(
                        nullExtensionDescription,
                        Severity.Info,
                        'private message',
                        { notificationId: 'git.parentRepository' },
                        []
                    ),
                /notificationTelemetry/
            );
        });

        for (const { identifier, notificationId, expected } of [
            { identifier: 'vscode.git', notificationId: 'git.parentRepository', expected: 'git.parentRepository' },
            {
                identifier: 'publisher.extension',
                notificationId: 'git.parentRepository',
                expected: 'extension.message'
            },
            {
                identifier: 'vscode.git',
                notificationId: 'typescript.workspaceVersion',
                expected: 'extension.message'
            },
            { identifier: 'vscode.git', notificationId: 'private/path', expected: 'extension.message' }
        ]) {
            test(`round-trips proposed notification IDs without changing message buttons (${identifier}, ${notificationId})`, async () => {
                const telemetry = new TestNotificationTelemetryService();
                const notifications = store.add(new NotificationService(store.add(new InMemoryStorageService())));
                store.add(
                    toDisposable(() => {
                        for (const item of [...notifications.model.notifications]) {
                            item.close();
                        }
                    })
                );
                const mainThread = store.add(
                    new MainThreadMessageService(
                        null!,
                        notifications,
                        emptyCommandService,
                        new TestDialogService(),
                        new TestExtensionService()
                    )
                );
                const extHost = new ExtHostMessageService(
                    SingleProxyRPCProtocol(mainThread),
                    store.add(new NullLogService())
                );
                const extension: IExtensionDescription = {
                    ...nullExtensionDescription,
                    identifier: new ExtensionIdentifier(identifier),
                    enabledApiProposals: ['notificationTelemetry']
                };
                const runner = store.add(new NotificationActionRunner(undefined, telemetry, notifications));
                const promise = extHost.showMessage(extension, Severity.Info, 'private message', { notificationId }, [
                    'private button'
                ]);
                const item = notifications.model.notifications[0];
                logNotificationShown(telemetry, item, 'toast');
                await runner.run(item.actions!.primary![0], item);
                item.close();

                assert.deepStrictEqual(
                    {
                        selected: await promise,
                        attribution: item.telemetry,
                        shown: telemetry.shown.map((event) => event.notificationId),
                        actions: telemetry.interactions.map((event) => [
                            event.notificationId,
                            event.extensionButtonIndex
                        ]),
                        privatePayload: JSON.stringify(telemetry.events).includes('private')
                    },
                    {
                        selected: 'private button',
                        attribution: { origin: 'extension', notificationId: expected, extensionId: identifier },
                        shown: [expected],
                        actions: [[expected, 0]],
                        privatePayload: false
                    }
                );
            });
        }

        for (const identifier of ['Publisher.Extension', undefined, '/private/extension']) {
            test(`attributes extension messages and button positions without inferring semantics (${identifier ?? 'missing'})`, async () => {
                const telemetry = new TestNotificationTelemetryService();
                const notifications = store.add(new NotificationService(store.add(new InMemoryStorageService())));
                store.add(
                    toDisposable(() => {
                        for (const item of [...notifications.model.notifications]) {
                            item.close();
                        }
                    })
                );
                const service = store.add(
                    new MainThreadMessageService(
                        null!,
                        notifications,
                        emptyCommandService,
                        new TestDialogService(),
                        new TestExtensionService()
                    )
                );
                const runner = store.add(new NotificationActionRunner(undefined, telemetry, notifications));
                const promise = service.$showMessage(
                    Severity.Warning,
                    'private message',
                    {
                        source: identifier
                            ? { identifier: new ExtensionIdentifier(identifier), label: 'private source label' }
                            : undefined
                    },
                    [{ handle: 2, title: 'Sign in to private server', isCloseAffordance: true }]
                );
                const item = notifications.model.notifications[0];
                logNotificationShown(telemetry, item, 'toast');
                if (identifier) {
                    await runner.run(item.actions!.secondary![0], item);
                }
                await runner.run(item.actions!.primary![0], item);
                item.close();
                const selected = await promise;
                assert.deepStrictEqual(
                    {
                        selected,
                        attribution: item.telemetry,
                        actions: telemetry.interactions.map((event) => [
                            event.interaction,
                            event.actionId,
                            event.extensionButtonIndex
                        ]),
                        privatePayload: JSON.stringify([...telemetry.shown, ...telemetry.interactions]).includes(
                            'private'
                        )
                    },
                    {
                        selected: 2,
                        attribution: {
                            origin: 'extension',
                            notificationId: 'extension.message',
                            extensionId: identifier === 'Publisher.Extension' ? 'publisher.extension' : 'unknown'
                        },
                        actions: [
                            ...(identifier ? [['secondaryAction', 'manageExtension', -1]] : []),
                            ['primaryAction', 'unknown', 2]
                        ],
                        privatePayload: false
                    }
                );
            });
        }
    });

    test('preserves command and web links in extension notifications', async () => {
        const store = new DisposableStore();
        try {
            let messageNodes: LinkedTextNode[] | undefined;
            const service = store.add(
                new MainThreadMessageService(
                    null!,
                    new EmptyNotificationService((notification) => {
                        const item = NotificationViewItem.create(notification, {
                            global: NotificationsFilter.OFF,
                            sources: new Map()
                        })!;
                        store.add(toDisposable(() => item.close()));
                        messageNodes = item.message.linkedText.nodes;
                        queueMicrotask(() => notification.actions!.primary![0].run());
                    }),
                    emptyCommandService,
                    new TestDialogService(),
                    new TestExtensionService()
                )
            );

            const selected = await service.$showMessage(
                Severity.Warning,
                'See [logs](command:python.viewOutput) or [documentation](https://example.com).',
                {},
                [{ handle: 42, title: 'Dismiss', isCloseAffordance: true }]
            );

            assert.deepStrictEqual(
                { selected, messageNodes },
                {
                    selected: 42,
                    messageNodes: [
                        'See ',
                        { label: 'logs', href: 'command:python.viewOutput' },
                        ' or ',
                        { label: 'documentation', href: 'https://example.com' },
                        '.'
                    ]
                }
            );
        } finally {
            store.dispose();
        }
    });

    test('propagte handle on select', async function () {
        const service = new MainThreadMessageService(
            null!,
            new EmptyNotificationService((notification) => {
                assert.strictEqual(notification.actions!.primary!.length, 1);
                queueMicrotask(() => notification.actions!.primary![0].run());
            }),
            emptyCommandService,
            new TestDialogService(),
            new TestExtensionService()
        );

        const handle = await service.$showMessage(1, 'h', {}, [
            { handle: 42, title: 'a thing', isCloseAffordance: true }
        ]);
        assert.strictEqual(handle, 42);

        service.dispose();
    });

    suite('modal', () => {
        test('calls dialog service', async () => {
            const service = new MainThreadMessageService(
                null!,
                emptyNotificationService,
                emptyCommandService,
                new (class extends mock<IDialogService>() {
                    override prompt({ type, message, buttons, cancelButton }: IPrompt<unknown>) {
                        assert.strictEqual(type, 1);
                        assert.strictEqual(message, 'h');
                        assert.strictEqual(buttons!.length, 1);
                        assert.strictEqual((cancelButton as IPromptButton<unknown>).label, 'Cancel');
                        return Promise.resolve({ result: buttons![0].run({ checkboxChecked: false }) });
                    }
                })(),
                new TestExtensionService()
            );

            const handle = await service.$showMessage(1, 'h', { modal: true }, [
                { handle: 42, title: 'a thing', isCloseAffordance: false }
            ]);
            assert.strictEqual(handle, 42);

            service.dispose();
        });

        test('returns undefined when cancelled', async () => {
            const service = new MainThreadMessageService(
                null!,
                emptyNotificationService,
                emptyCommandService,
                new (class extends mock<IDialogService>() {
                    override prompt(prompt: IPrompt<unknown>) {
                        return Promise.resolve({
                            result: (prompt.cancelButton as IPromptButton<unknown>).run({ checkboxChecked: false })
                        });
                    }
                })(),
                new TestExtensionService()
            );

            const handle = await service.$showMessage(1, 'h', { modal: true }, [
                { handle: 42, title: 'a thing', isCloseAffordance: false }
            ]);
            assert.strictEqual(handle, undefined);

            service.dispose();
        });

        test('hides Cancel button when not needed', async () => {
            const service = new MainThreadMessageService(
                null!,
                emptyNotificationService,
                emptyCommandService,
                new (class extends mock<IDialogService>() {
                    override prompt({ buttons, cancelButton }: IPrompt<unknown>) {
                        assert.strictEqual(buttons!.length, 0);
                        assert.ok(cancelButton);
                        return Promise.resolve({
                            result: (cancelButton as IPromptButton<unknown>).run({ checkboxChecked: false })
                        });
                    }
                })(),
                new TestExtensionService()
            );

            const handle = await service.$showMessage(1, 'h', { modal: true }, [
                { handle: 42, title: 'a thing', isCloseAffordance: true }
            ]);
            assert.strictEqual(handle, 42);

            service.dispose();
        });
    });
});

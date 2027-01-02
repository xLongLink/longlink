/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/tests/editor/core/common/utils.js';

import { toAction } from '@/base/common/actions.js';
import { toDisposable } from '@/base/common/lifecycle.js';
import { IPromptChoice, IPromptChoiceWithMenu, Severity } from '@/platform/notification/common/notification.js';
import {
    extensionNotificationTelemetry,
    ExtensionNotificationTelemetryId,
    getNotificationActionTelemetry,
    getNotificationTelemetrySource,
    NotificationActionTelemetryId,
    NotificationTelemetryId,
    withNotificationActionTelemetry
} from '@/platform/notification/common/notificationTelemetry.js';
import { InMemoryStorageService, StorageScope, StorageTarget } from '@/platform/storage/common/storage.js';
import { ChoiceAction } from '@/workbench/common/notifications.js';
import { NotificationService } from '@/workbench/services/notification/common/notificationService.js';

suite('Notification telemetry contract', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    let service: NotificationService;
    let storage: InMemoryStorageService;

    setup(() => {
        storage = store.add(new InMemoryStorageService());
        service = store.add(new NotificationService(storage));
        store.add(
            toDisposable(() => {
                for (const item of [...service.model.notifications]) {
                    item.close();
                }
            })
        );
    });

    test('built-in type IDs are unique and resolve to core sources', () => {
        const ids = Object.values(NotificationTelemetryId);
        const sources = ids.map(getNotificationTelemetrySource);
        assert.deepStrictEqual(
            {
                unique: new Set(ids).size,
                sources,
                representative: [
                    NotificationTelemetryId.AuthenticationSignIn,
                    NotificationTelemetryId.AgentHostProgress,
                    NotificationTelemetryId.PluginRepositoryClone
                ]
            },
            {
                unique: ids.length,
                sources: ids.map((notificationId) => ({ origin: 'core', notificationId, extensionId: 'none' })),
                representative: ['authentication.signIn', 'agentHost.progress', 'plugins.repository.clone']
            }
        );
    });

    test('unknown and forged metadata are rejected', () => {
        for (const unsafe of [
            undefined,
            '/private/path',
            'publisher.extension',
            { origin: 'extension', extensionId: 'publisher.extension' },
            { id: NotificationTelemetryId.AuthenticationSignIn }
        ]) {
            const action = toAction({ id: 'private action ID', label: 'private button label', run: () => {} });
            // @ts-expect-error Deliberately exercise untyped input without accepting arbitrary action IDs.
            withNotificationActionTelemetry(action, 'private action metadata');
            assert.strictEqual(getNotificationActionTelemetry(action), undefined);
            // @ts-expect-error Exercise untrusted metadata at the platform boundary.
            assert.strictEqual(getNotificationTelemetrySource(unsafe).origin, 'unknown');
        }
    });
    test('extension attribution requires bridge-issued metadata and a publisher.extension identifier', () => {
        const metadata = extensionNotificationTelemetry('Publisher.Extension', 'message');
        assert.deepStrictEqual(
            [
                getNotificationTelemetrySource(metadata),
                getNotificationTelemetrySource({ ...metadata }),
                getNotificationTelemetrySource(extensionNotificationTelemetry(undefined, 'progress')),
                getNotificationTelemetrySource(extensionNotificationTelemetry('user@example.com', 'message')),
                getNotificationTelemetrySource(extensionNotificationTelemetry('/private/extension', 'progress')),
                getNotificationTelemetrySource(
                    extensionNotificationTelemetry(`publisher.${'a'.repeat(256)}`, 'message')
                )
            ],
            [
                { origin: 'extension', notificationId: 'extension.message', extensionId: 'publisher.extension' },
                { origin: 'unknown', notificationId: 'unknown', extensionId: 'unknown' },
                { origin: 'extension', notificationId: 'extension.progress', extensionId: 'unknown' },
                { origin: 'extension', notificationId: 'extension.message', extensionId: 'unknown' },
                { origin: 'extension', notificationId: 'extension.progress', extensionId: 'unknown' },
                { origin: 'extension', notificationId: 'extension.message', extensionId: 'unknown' }
            ]
        );
    });

    test('audited primary, secondary and dropdown choices survive handle updates', () => {
        const choices: (IPromptChoice | IPromptChoiceWithMenu)[] = [
            {
                label: 'Continue',
                telemetryId: NotificationActionTelemetryId.Continue,
                run: () => {},
                isSecondary: false,
                menu: [{ label: 'Decline', telemetryId: NotificationActionTelemetryId.Decline, run: () => {} }]
            },
            { label: 'Reload', telemetryId: NotificationActionTelemetryId.Reload, isSecondary: true, run: () => {} }
        ];
        const handle = service.prompt(Severity.Warning, 'private prompt', choices, {
            telemetry: NotificationTelemetryId.AuthenticationContinue
        });
        const item = service.model.notifications[0];
        const primary = item.actions!.primary![0];
        const secondary = item.actions!.secondary![0];
        assert.ok(primary instanceof ChoiceAction);
        const dropdown = primary.menu![0];
        store.add(dropdown);
        handle.updateMessage('another private prompt');
        handle.updateSeverity(Severity.Error);
        handle.updateActions({ primary: [primary], secondary: [secondary] });
        item.updateVisibility(true);
        assert.deepStrictEqual([primary, secondary, dropdown].map(getNotificationActionTelemetry), [
            'continue',
            'reload',
            'decline'
        ]);
    });
    test('approved extension notification types are scoped to the originating extension and kind', () => {
        const ids = Object.values(ExtensionNotificationTelemetryId);
        const sources = ids.map((id) => {
            const extensionId = id.startsWith('git.') ? 'vscode.git' : 'vscode.typescript-language-features';
            return getNotificationTelemetrySource(extensionNotificationTelemetry(extensionId, 'message', id));
        });

        assert.deepStrictEqual(
            {
                unique: new Set(ids).size,
                ids: sources.map((source) => source.notificationId),
                origins: [...new Set(sources.map((source) => source.origin))],
                normalized: getNotificationTelemetrySource(
                    extensionNotificationTelemetry(
                        'VSCode.Git',
                        'message',
                        ExtensionNotificationTelemetryId.GitParentRepository
                    )
                ),
                wrongExtension: getNotificationTelemetrySource(
                    extensionNotificationTelemetry(
                        'publisher.extension',
                        'message',
                        ExtensionNotificationTelemetryId.GitParentRepository
                    )
                ),
                wrongProgressKind: getNotificationTelemetrySource(
                    extensionNotificationTelemetry(
                        'vscode.git',
                        'progress',
                        ExtensionNotificationTelemetryId.GitParentRepository
                    )
                )
            },
            {
                unique: ids.length,
                ids,
                origins: ['extension'],
                normalized: { origin: 'extension', notificationId: 'git.parentRepository', extensionId: 'vscode.git' },
                wrongExtension: {
                    origin: 'extension',
                    notificationId: 'extension.message',
                    extensionId: 'publisher.extension'
                },
                wrongProgressKind: {
                    origin: 'extension',
                    notificationId: 'extension.progress',
                    extensionId: 'vscode.git'
                }
            }
        );
    });

    test('unapproved extension IDs retain generic attribution without exposing their values', () => {
        for (const id of [
            undefined,
            '',
            'private/path',
            'private@example.com',
            'git.parentRepository.private',
            NotificationTelemetryId.AuthenticationSignIn
        ]) {
            const source = getNotificationTelemetrySource(extensionNotificationTelemetry('vscode.git', 'message', id));
            assert.strictEqual(source.notificationId, 'extension.message');
        }
    });
    test('different metadata does not prevent replacement of a duplicate notification', () => {
        const first = service.notify({
            severity: Severity.Info,
            id: 'same',
            message: 'First',
            telemetry: NotificationTelemetryId.ExtensionInstall
        });
        let closed = false;
        store.add(
            first.onDidClose(() => {
                closed = true;
            })
        );
        service.notify({
            severity: Severity.Info,
            id: 'same',
            message: 'Replacement',
            telemetry: NotificationTelemetryId.ExtensionDownload
        });
        assert.ok(closed);
        assert.deepStrictEqual(
            service.model.notifications.map((item) => item.message.raw),
            ['Replacement']
        );
    });
    test('never-show-again suppresses both prompts and notifications', () => {
        storage.store('neverAgain', true, StorageScope.APPLICATION, StorageTarget.USER);
        service.notify({
            severity: Severity.Info,
            message: 'Suppressed',
            telemetry: NotificationTelemetryId.ExtensionsDisabled,
            neverShowAgain: { id: 'neverAgain' }
        });
        service.prompt(Severity.Info, 'Suppressed prompt', [], {
            telemetry: NotificationTelemetryId.ExtensionsDisabled,
            neverShowAgain: { id: 'neverAgain' }
        });
        assert.strictEqual(service.model.notifications.length, 0);
    });
    test('only an explicitly annotated cancel action is cancellation and invalid indexes are omitted', () => {
        const fakeCancel = toAction({ id: 'progress.cancel', label: 'Cancel', run: () => {} });
        const cancel = withNotificationActionTelemetry(
            toAction({ id: 'arbitrary', label: 'Skip', run: () => {} }),
            NotificationActionTelemetryId.ProgressCancel
        );
        const invalidIndex = withNotificationActionTelemetry(
            toAction({ id: 'extension', label: 'Private', run: () => {} }),
            { extensionButtonIndex: Infinity }
        );
        assert.strictEqual(getNotificationActionTelemetry(fakeCancel), undefined);
        assert.strictEqual(getNotificationActionTelemetry(cancel), NotificationActionTelemetryId.ProgressCancel);
        assert.strictEqual(getNotificationActionTelemetry(invalidIndex), undefined);
    });
});

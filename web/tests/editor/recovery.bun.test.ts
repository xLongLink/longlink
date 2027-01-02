import { afterEach, expect, mock, test } from 'bun:test';

import { Emitter, Event } from '@/base/common/event.js';
import { DisposableStore } from '@/base/common/lifecycle.js';
import { URI } from '@/base/common/uri.js';
import { NullLogService } from '@/platform/log/common/log.js';
import type { IBrowserWorkbenchEnvironmentService } from '@/workbench/services/environment/browser/environmentService.js';
import type { ILifecycleService } from '@/workbench/services/lifecycle/common/lifecycle.js';
import { BrowserWorkingCopyBackupTracker } from '@/workbench/services/workingCopy/browser/workingCopyBackupTracker.js';
import type { IWorkingCopy } from '@/workbench/services/workingCopy/common/workingCopy.js';
import type { IWorkingCopyBackupService } from '@/workbench/services/workingCopy/common/workingCopyBackup.js';
import type { IWorkingCopyEditorService } from '@/workbench/services/workingCopy/common/workingCopyEditorService.js';
import { WorkingCopyService } from '@/workbench/services/workingCopy/common/workingCopyService.js';
import { upcastPartial } from '@web/tests/editor/core/common/mock.js';

const disposables = new DisposableStore();
afterEach(() => disposables.clear());

function setup(request: (operation: string) => Promise<void>) {
    const reconnect = disposables.add(new Emitter<void>());
    const content = disposables.add(new Emitter<void>());
    const copies = disposables.add(new WorkingCopyService());
    const tracker = disposables.add(new BrowserWorkingCopyBackupTracker(
        upcastPartial<IWorkingCopyBackupService>({
            getBackups: async () => [],
            backup: (_copy, _content, version) => request(`put ${version}`),
            discardBackup: identifier => request(`delete ${identifier.resource.path}`)
        }),
        upcastPartial({}),
        copies,
        upcastPartial<ILifecycleService>({ onBeforeShutdown: Event.None, onWillShutdown: Event.None, when: async () => {} }),
        new NullLogService(),
        upcastPartial<IWorkingCopyEditorService>({ onDidRegisterHandler: Event.None }),
        upcastPartial({}),
        upcastPartial<IBrowserWorkbenchEnvironmentService>({
            options: {
                workspaceRecovery: {
                    root: URI.parse('vswork-recovery://server/backups'),
                    provider: upcastPartial({}),
                    onDidReconnect: reconnect.event
                }
            }
        })
    ));
    const save = mock(async () => true);
    const copy = upcastPartial<IWorkingCopy>({
        resource: URI.parse('vswork://server/draft'),
        typeId: 'text',
        backupDelay: 0,
        onDidChangeDirty: Event.None,
        onDidChangeContent: content.event,
        onDidSave: Event.None,
        isModified: () => true,
        isDirty: () => true,
        backup: async () => ({}),
        save
    });
    const registration = disposables.add(copies.registerWorkingCopy(copy));
    return { reconnect, content, tracker, registration, save };
}

test.each(['before', 'after'])('retries the latest draft when the write fails %s reconnect', async timing => {
    const started = Promise.withResolvers<void>();
    const pending = Promise.withResolvers<void>();
    const stored = Promise.withResolvers<void>();
    const request = mock(async (_operation: string) => {
        if (request.mock.calls.length === 1) {
            started.resolve();
            await pending.promise;
            return;
        }
        stored.resolve();
    });
    const { content, reconnect, save } = setup(request);
    content.fire();
    content.fire();
    await started.promise;

    if (timing === 'after') reconnect.fire();
    pending.reject(new Error('offline'));
    await Bun.sleep(0);
    if (timing === 'before') reconnect.fire();
    await stored.promise;
    await Bun.sleep(0);
    reconnect.fire();
    await Bun.sleep(1);

    expect(request.mock.calls).toEqual([['put 2'], ['put 2']]);
    expect(save).not.toHaveBeenCalled();
});

test('closing cancels an in-flight draft and retries only the failed deletion', async () => {
    const started = Promise.withResolvers<void>();
    const pending = Promise.withResolvers<void>();
    const request = mock(async (operation: string) => {
        if (operation.startsWith('put')) {
            started.resolve();
            await pending.promise;
        } else if (request.mock.calls.length === 2) {
            throw new Error('offline');
        }
    });
    const { registration, reconnect, tracker } = setup(request);
    await started.promise;
    registration.dispose();
    pending.reject(new Error('disconnected'));
    await Bun.sleep(0);

    reconnect.fire();
    await Bun.sleep(0);
    reconnect.fire();
    tracker.dispose();

    expect(request.mock.calls).toEqual([['put 0'], ['delete /draft'], ['delete /draft']]);
    expect(reconnect.hasListeners()).toBe(false);
});

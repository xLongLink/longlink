import { expect, test } from 'bun:test';

import { DeferredPromise } from '@/vs/base/common/async.js';
import { DisposableStore } from '@/vs/base/common/lifecycle.js';
import { URI } from '@/vs/base/common/uri.js';
import { mock } from '@web/editor/tests/core/common/mock.js';
import { FileService } from '@/vs/platform/files/common/fileService.js';
import { NullLogService } from '@/vs/platform/log/common/log.js';
import { ExtensionService } from '@/vs/workbench/services/extensions/browser/extensionService.js';
import { ActivationKind } from '@/vs/workbench/services/extensions/common/extensions.js';
import { ILifecycleService, LifecyclePhase } from '@/vs/workbench/services/lifecycle/common/lifecycle.js';

class Lifecycle extends mock<ILifecycleService>() {
    readonly ready = new DeferredPromise<void>();
    override when(phase: LifecyclePhase) {
        expect(phase).toBe(LifecyclePhase.Ready);
        return this.ready.p;
    }
}

test('workbench startup releases waiting commands and registers once', async () => {
    const store = new DisposableStore();
    try {
        const lifecycle = new Lifecycle();
        const files = store.add(new FileService(new NullLogService()));
        const service = store.add(new ExtensionService(files, lifecycle));
        const events: string[] = [];
        store.add(service.onDidRegisterExtensions(() => events.push('registered')));
        const command = service.activateByEvent('onCommand:open').then(() => events.push('command'));
        await Promise.resolve();
        expect(events).toEqual([]);

        await lifecycle.ready.complete();
        await command;

        expect(events).toEqual(['registered', 'command']);
        expect(service.activationEventIsDone('onCommand:open')).toBe(true);
        expect(await service.whenInstalledExtensionsRegistered()).toBe(true);
    } finally {
        store.dispose();
    }
});

test('immediate activation unblocks startup and disposal releases both fetch providers', async () => {
    const store = new DisposableStore();
    try {
        const lifecycle = new Lifecycle();
        const files = store.add(new FileService(new NullLogService()));
        const service = store.add(new ExtensionService(files, lifecycle));
        const resources = [URI.parse('http://example.org'), URI.parse('https://example.org')];
        let registrations = 0;
        store.add(service.onDidRegisterExtensions(() => registrations++));

        await service.activateByEvent('onStartupFinished', ActivationKind.Immediate);
        expect(registrations).toBe(1);
        await lifecycle.ready.complete();
        expect(registrations).toBe(1);
        for (const resource of resources) expect(files.hasProvider(resource)).toBe(true);

        service.dispose();
        for (const resource of resources) expect(files.hasProvider(resource)).toBe(false);
    } finally {
        store.dispose();
    }
});

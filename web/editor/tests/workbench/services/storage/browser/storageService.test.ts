/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { deepStrictEqual, rejects, strictEqual } from 'assert';

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { joinPath } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { IStorageChangeEvent, Storage } from '@vswork/core/parts/storage/common/storage.js';
import { flakySuite } from '@vswork/core/tests/common/testUtils.js';
import { runWithFakedTimers } from '@vswork/core/tests/common/timeTravelScheduler.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '@vswork/platform/files/common/inMemoryFilesystemProvider.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';
import { createSuite } from '@vswork/platform/tests/storage/common/storageService.test.js';
import { IUserDataProfile } from '@vswork/platform/userDataProfile/common/userDataProfile.js';

import {
    BrowserStorageService,
    IndexedDBStorageDatabase
} from '../../../../../../src/vs/workbench/services/storage/browser/storageService.js';
import { UserDataProfileService } from '../../../../../../src/vs/workbench/services/userDataProfile/common/userDataProfileService.js';

async function createStorageService(): Promise<[DisposableStore, BrowserStorageService]> {
    const disposables = new DisposableStore();
    const logService = new NullLogService();

    const fileService = disposables.add(new FileService(logService));

    const userDataProvider = disposables.add(new InMemoryFileSystemProvider());
    disposables.add(fileService.registerProvider(Schemas.vscodeUserData, userDataProvider));

    const profilesRoot = URI.file('/profiles').with({ scheme: Schemas.inMemory });

    const inMemoryExtraProfileRoot = joinPath(profilesRoot, 'extra');
    const inMemoryExtraProfile: IUserDataProfile = {
        id: 'id',
        name: 'inMemory',
        isDefault: false,
        location: inMemoryExtraProfileRoot,
        globalStorageHome: joinPath(inMemoryExtraProfileRoot, 'globalStorageHome'),
        settingsResource: joinPath(inMemoryExtraProfileRoot, 'settingsResource'),
        keybindingsResource: joinPath(inMemoryExtraProfileRoot, 'keybindingsResource'),
        tasksResource: joinPath(inMemoryExtraProfileRoot, 'tasksResource'),
        mcpResource: joinPath(inMemoryExtraProfileRoot, 'mcp.json'),
        languageModelsResource: joinPath(inMemoryExtraProfileRoot, 'chatLanguageModels.json'),
        promptsHome: joinPath(inMemoryExtraProfileRoot, 'promptsHome'),
        extensionsResource: joinPath(inMemoryExtraProfileRoot, 'extensionsResource'),
        cacheHome: joinPath(inMemoryExtraProfileRoot, 'cache'),
        agentPluginsHome: joinPath(inMemoryExtraProfileRoot, 'agentPluginsHome')
    };

    const storageService = disposables.add(
        new BrowserStorageService(
            { id: 'workspace-storage-test' },
            disposables.add(new UserDataProfileService(inMemoryExtraProfile)),
            logService
        )
    );

    await storageService.initialize();

    return [disposables, storageService];
}

flakySuite('StorageService (browser)', function () {
    const disposables = new DisposableStore();
    let storageService: BrowserStorageService;

    createSuite<BrowserStorageService>({
        setup: async () => {
            const res = await createStorageService();
            disposables.add(res[0]);
            storageService = res[1];

            return storageService;
        },
        teardown: async () => {
            await storageService.clear();
            disposables.clear();
        }
    });

    ensureNoDisposablesAreLeakedInTestSuite();
});

flakySuite('StorageService (browser specific)', () => {
    const disposables = new DisposableStore();
    let storageService: BrowserStorageService;

    setup(async () => {
        const res = await createStorageService();
        disposables.add(res[0]);

        storageService = res[1];
    });

    teardown(async () => {
        await storageService.clear();
        disposables.clear();
    });

    test.skip('clear', () => {
        // slow test and also only ever being used as a developer action
        return runWithFakedTimers({ useFakeTimers: true }, async () => {
            storageService.store('bar', 'foo', StorageScope.APPLICATION, StorageTarget.MACHINE);
            storageService.store('bar', 3, StorageScope.APPLICATION, StorageTarget.USER);
            storageService.store('bar', 'foo', StorageScope.PROFILE, StorageTarget.MACHINE);
            storageService.store('bar', 3, StorageScope.PROFILE, StorageTarget.USER);
            storageService.store('bar', 'foo', StorageScope.WORKSPACE, StorageTarget.MACHINE);
            storageService.store('bar', 3, StorageScope.WORKSPACE, StorageTarget.USER);

            await storageService.clear();

            for (const scope of [StorageScope.APPLICATION, StorageScope.PROFILE, StorageScope.WORKSPACE]) {
                for (const target of [StorageTarget.USER, StorageTarget.MACHINE]) {
                    strictEqual(storageService.get('bar', scope), undefined);
                    strictEqual(storageService.keys(scope, target).length, 0);
                }
            }
        });
    });

    test('application database access shares storage state and fallback', async () => {
        storageService.store('key', 'first', StorageScope.APPLICATION, StorageTarget.MACHINE);
        await storageService.flush();
        const before = await storageService.getApplicationStorageValue('key');
        const result = await storageService.compareAndSwapApplicationStorage('key', 'first', 'second');

        deepStrictEqual(
            { before, result, serviceValue: storageService.get('key', StorageScope.APPLICATION) },
            { before: 'first', result: { swapped: true, currentValue: 'second' }, serviceValue: 'second' }
        );
    });
    test('application-shared compare-and-swap stays machine-local and publishes the new value', async () => {
        const result = await storageService.compareAndSwapApplicationSharedValue('shared-claim', undefined, 'owner');
        const rejected = await storageService.compareAndSwapApplicationSharedValue('shared-claim', undefined, 'other');
        deepStrictEqual(
            {
                result,
                rejected,
                value: await storageService.readApplicationSharedValue('shared-claim'),
                cached: storageService.get('shared-claim', StorageScope.APPLICATION_SHARED),
                machine: storageService
                    .keys(StorageScope.APPLICATION_SHARED, StorageTarget.MACHINE)
                    .includes('shared-claim'),
                synced: storageService
                    .keys(StorageScope.APPLICATION_SHARED, StorageTarget.USER)
                    .includes('shared-claim')
            },
            {
                result: { swapped: true, currentValue: 'owner' },
                rejected: { swapped: false, currentValue: 'owner' },
                value: 'owner',
                cached: 'owner',
                machine: true,
                synced: false
            }
        );
    });

    ensureNoDisposablesAreLeakedInTestSuite();
});

flakySuite('IndexDBStorageDatabase (browser)', () => {
    const id = 'workspace-storage-db-test';
    const logService = new NullLogService();

    const disposables = new DisposableStore();

    teardown(async () => {
        const storage = disposables.add(await IndexedDBStorageDatabase.create({ id }, logService));
        await storage.clear();

        disposables.clear();
    });

    test('Basics', async () => {
        let storage = disposables.add(
            new Storage(disposables.add(await IndexedDBStorageDatabase.create({ id }, logService)))
        );

        await storage.init();

        // Insert initial data
        Promise.resolve(storage.set('bar', 'foo')).catch(onUnexpectedError);
        Promise.resolve(storage.set('barNumber', 55)).catch(onUnexpectedError);
        Promise.resolve(storage.set('barBoolean', true)).catch(onUnexpectedError);
        Promise.resolve(storage.set('barUndefined', undefined)).catch(onUnexpectedError);
        Promise.resolve(storage.set('barNull', null)).catch(onUnexpectedError);

        strictEqual(storage.get('bar'), 'foo');
        strictEqual(storage.get('barNumber'), '55');
        strictEqual(storage.get('barBoolean'), 'true');
        strictEqual(storage.get('barUndefined'), undefined);
        strictEqual(storage.get('barNull'), undefined);

        strictEqual(storage.size, 3);
        strictEqual(storage.items.size, 3);

        await storage.close();

        storage = disposables.add(
            new Storage(disposables.add(await IndexedDBStorageDatabase.create({ id }, logService)))
        );

        await storage.init();

        // Check initial data still there
        strictEqual(storage.get('bar'), 'foo');
        strictEqual(storage.get('barNumber'), '55');
        strictEqual(storage.get('barBoolean'), 'true');
        strictEqual(storage.get('barUndefined'), undefined);
        strictEqual(storage.get('barNull'), undefined);

        strictEqual(storage.size, 3);
        strictEqual(storage.items.size, 3);

        // Update data
        Promise.resolve(storage.set('bar', 'foo2')).catch(onUnexpectedError);
        Promise.resolve(storage.set('barNumber', 552)).catch(onUnexpectedError);

        strictEqual(storage.get('bar'), 'foo2');
        strictEqual(storage.get('barNumber'), '552');

        await storage.close();

        storage = disposables.add(
            new Storage(disposables.add(await IndexedDBStorageDatabase.create({ id }, logService)))
        );

        await storage.init();

        // Check initial data still there
        strictEqual(storage.get('bar'), 'foo2');
        strictEqual(storage.get('barNumber'), '552');
        strictEqual(storage.get('barBoolean'), 'true');
        strictEqual(storage.get('barUndefined'), undefined);
        strictEqual(storage.get('barNull'), undefined);

        strictEqual(storage.size, 3);
        strictEqual(storage.items.size, 3);

        // Delete data
        Promise.resolve(storage.delete('bar')).catch(onUnexpectedError);
        Promise.resolve(storage.delete('barNumber')).catch(onUnexpectedError);
        Promise.resolve(storage.delete('barBoolean')).catch(onUnexpectedError);

        strictEqual(storage.get('bar', 'undefined'), 'undefined');
        strictEqual(storage.get('barNumber', 'undefinedNumber'), 'undefinedNumber');
        strictEqual(storage.get('barBoolean', 'undefinedBoolean'), 'undefinedBoolean');

        strictEqual(storage.size, 0);
        strictEqual(storage.items.size, 0);

        await storage.close();

        storage = disposables.add(
            new Storage(disposables.add(await IndexedDBStorageDatabase.create({ id }, logService)))
        );

        await storage.init();

        strictEqual(storage.get('bar', 'undefined'), 'undefined');
        strictEqual(storage.get('barNumber', 'undefinedNumber'), 'undefinedNumber');
        strictEqual(storage.get('barBoolean', 'undefinedBoolean'), 'undefinedBoolean');

        strictEqual(storage.size, 0);
        strictEqual(storage.items.size, 0);
    });

    test('compareAndSwap', async () => {
        const database = disposables.add(await IndexedDBStorageDatabase.create({ id }, logService));
        await database.updateItems({
            insert: new Map([
                ['key', 'first'],
                ['unrelated', 'sentinel']
            ])
        });

        const rejected = await database.compareAndSwap('key', 'stale', 'second');
        const accepted = await database.compareAndSwap('key', 'first', 'second');
        const items = await database.getItems();
        const value = await database.getValue('key');

        deepStrictEqual(
            { rejected, accepted, value, unrelated: items.get('unrelated') },
            {
                rejected: { swapped: false, currentValue: 'first' },
                accepted: { swapped: true, currentValue: 'second' },
                value: 'second',
                unrelated: 'sentinel'
            }
        );
    });

    test('compareAndSwap rejects after close without modifying stored values', async () => {
        const database = disposables.add(await IndexedDBStorageDatabase.create({ id }, logService));
        await database.updateItems({
            insert: new Map([
                ['key', 'first'],
                ['unrelated', 'sentinel']
            ])
        });
        await database.close();

        await rejects(database.compareAndSwap('key', 'first', 'second'));

        const reopened = disposables.add(await IndexedDBStorageDatabase.create({ id }, logService));
        const items = await reopened.getItems();
        deepStrictEqual(
            { value: items.get('key'), unrelated: items.get('unrelated') },
            { value: 'first', unrelated: 'sentinel' }
        );
    });

    test('compareAndSwap is atomic across database connections', async () => {
        const databaseA = disposables.add(await IndexedDBStorageDatabase.create({ id }, logService));
        const databaseB = disposables.add(await IndexedDBStorageDatabase.create({ id }, logService));
        await databaseA.updateItems({ insert: new Map([['key', 'first']]) });

        const results = await Promise.all([
            databaseA.compareAndSwap('key', 'first', 'second'),
            databaseB.compareAndSwap('key', 'first', 'third')
        ]);
        const finalValue = (await databaseA.getItems()).get('key');
        const winner = results.find((result) => result.swapped);
        const loser = results.find((result) => !result.swapped);

        deepStrictEqual(
            {
                swappedCount: results.filter((result) => result.swapped).length,
                finalValue,
                winnerValue: winner?.currentValue,
                loserValue: loser?.currentValue
            },
            {
                swappedCount: 1,
                finalValue: winner?.currentValue,
                winnerValue: winner?.currentValue,
                loserValue: winner?.currentValue
            }
        );
    });

    test('Clear', async () => {
        let storage = disposables.add(
            new Storage(disposables.add(await IndexedDBStorageDatabase.create({ id }, logService)))
        );

        await storage.init();

        Promise.resolve(storage.set('bar', 'foo')).catch(onUnexpectedError);
        Promise.resolve(storage.set('barNumber', 55)).catch(onUnexpectedError);
        Promise.resolve(storage.set('barBoolean', true)).catch(onUnexpectedError);

        await storage.close();

        const db = disposables.add(await IndexedDBStorageDatabase.create({ id }, logService));
        storage = disposables.add(new Storage(db));

        await storage.init();
        await db.clear();

        storage = disposables.add(
            new Storage(disposables.add(await IndexedDBStorageDatabase.create({ id }, logService)))
        );

        await storage.init();

        strictEqual(storage.get('bar'), undefined);
        strictEqual(storage.get('barNumber'), undefined);
        strictEqual(storage.get('barBoolean'), undefined);

        strictEqual(storage.size, 0);
        strictEqual(storage.items.size, 0);
    });

    test('Inserts and Deletes at the same time', async () => {
        let storage = disposables.add(
            new Storage(disposables.add(await IndexedDBStorageDatabase.create({ id }, logService)))
        );

        await storage.init();

        Promise.resolve(storage.set('bar', 'foo')).catch(onUnexpectedError);
        Promise.resolve(storage.set('barNumber', 55)).catch(onUnexpectedError);
        Promise.resolve(storage.set('barBoolean', true)).catch(onUnexpectedError);

        await storage.close();

        storage = disposables.add(
            new Storage(disposables.add(await IndexedDBStorageDatabase.create({ id }, logService)))
        );

        await storage.init();

        Promise.resolve(storage.set('bar', 'foobar')).catch(onUnexpectedError);
        const largeItem = JSON.stringify({ largeItem: 'Hello World'.repeat(1000) });
        Promise.resolve(storage.set('largeItem', largeItem)).catch(onUnexpectedError);
        Promise.resolve(storage.delete('barNumber')).catch(onUnexpectedError);
        Promise.resolve(storage.delete('barBoolean')).catch(onUnexpectedError);

        await storage.close();

        storage = disposables.add(
            new Storage(disposables.add(await IndexedDBStorageDatabase.create({ id }, logService)))
        );

        await storage.init();

        strictEqual(storage.get('bar'), 'foobar');
        strictEqual(storage.get('largeItem'), largeItem);
        strictEqual(storage.get('barNumber'), undefined);
        strictEqual(storage.get('barBoolean'), undefined);
    });

    test('Storage change event', async () => {
        const storage = disposables.add(
            new Storage(disposables.add(await IndexedDBStorageDatabase.create({ id }, logService)))
        );
        let storageChangeEvents: IStorageChangeEvent[] = [];
        disposables.add(storage.onDidChangeStorage((e) => storageChangeEvents.push(e)));

        await storage.init();

        Promise.resolve(storage.set('notExternal', 42)).catch(onUnexpectedError);
        let storageValueChangeEvent = storageChangeEvents.find((e) => e.key === 'notExternal');
        strictEqual(storageValueChangeEvent?.external, false);
        storageChangeEvents = [];

        Promise.resolve(storage.set('isExternal', 42, true)).catch(onUnexpectedError);
        storageValueChangeEvent = storageChangeEvents.find((e) => e.key === 'isExternal');
        strictEqual(storageValueChangeEvent?.external, true);

        Promise.resolve(storage.delete('notExternal')).catch(onUnexpectedError);
        storageValueChangeEvent = storageChangeEvents.find((e) => e.key === 'notExternal');
        strictEqual(storageValueChangeEvent?.external, false);

        Promise.resolve(storage.delete('isExternal', true)).catch(onUnexpectedError);
        storageValueChangeEvent = storageChangeEvents.find((e) => e.key === 'isExternal');
        strictEqual(storageValueChangeEvent?.external, true);
    });

    ensureNoDisposablesAreLeakedInTestSuite();
});

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { URI } from '@vswork/core/common/uri.js';
import {
    InMemoryStorageDatabase,
    IStorageItemsChangeEvent,
    IUpdateRequest,
    Storage
} from '@vswork/core/parts/storage/common/storage.js';
import { runWithFakedTimers } from '@vswork/core/tests/common/timeTravelScheduler.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import {
    InMemoryStorageService,
    loadKeyTargets,
    StorageTarget,
    TARGET_KEY
} from '../../../../../src/vs/platform/storage/common/storage.js';
import { IUserDataProfile, toUserDataProfile } from '../../../../../src/vs/platform/userDataProfile/common/userDataProfile.js';
import {
    AbstractUserDataProfileStorageService,
    IUserDataProfileStorageService
} from '../../../../../src/vs/platform/userDataProfile/common/userDataProfileStorageService.js';

class TestStorageDatabase extends InMemoryStorageDatabase {
    private readonly _onDidChangeItemsExternal = new Emitter<IStorageItemsChangeEvent>();
    override readonly onDidChangeItemsExternal = this._onDidChangeItemsExternal.event;

    override async updateItems(request: IUpdateRequest): Promise<void> {
        await super.updateItems(request);
        if (request.insert || request.delete) {
            this._onDidChangeItemsExternal.fire({ changed: request.insert, deleted: request.delete });
        }
    }
}

export class TestUserDataProfileStorageService
    extends AbstractUserDataProfileStorageService
    implements IUserDataProfileStorageService
{
    readonly onDidChange = Event.None;
    private databases = new Map<string, InMemoryStorageDatabase>();

    protected createStorageDatabase(profile: IUserDataProfile): Promise<InMemoryStorageDatabase> {
        return asPromise(() => {
            let database = this.databases.get(profile.id);
            if (!database) {
                this.databases.set(profile.id, (database = new TestStorageDatabase()));
            }
            return database;
        });
    }

    setupStorageDatabase(profile: IUserDataProfile): Promise<InMemoryStorageDatabase> {
        return this.createStorageDatabase(profile);
    }
}

suite('ProfileStorageService', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();
    const profile = toUserDataProfile('test', 'test', URI.file('foo'), URI.file('cache'));
    let testObject: TestUserDataProfileStorageService;
    let storage: Storage;

    setup(async () => {
        testObject = disposables.add(
            new TestUserDataProfileStorageService(false, disposables.add(new InMemoryStorageService()))
        );
        storage = disposables.add(new Storage(await testObject.setupStorageDatabase(profile)));
        await storage.init();
    });

    test('read empty storage', () =>
        runWithFakedTimers<void>({ useFakeTimers: true }, async () => {
            const actual = await testObject.readStorageData(profile);

            assert.strictEqual(actual.size, 0);
        }));

    test('read storage with data', () =>
        runWithFakedTimers<void>({ useFakeTimers: true }, async () => {
            Promise.resolve(storage.set('foo', 'bar')).catch(onUnexpectedError);
            Promise.resolve(storage.set(TARGET_KEY, JSON.stringify({ foo: StorageTarget.USER }))).catch(
                onUnexpectedError
            );
            await storage.flush();

            const actual = await testObject.readStorageData(profile);

            assert.strictEqual(actual.size, 1);
            assert.deepStrictEqual(actual.get('foo'), { value: 'bar', target: StorageTarget.USER, scope: 0 });
        }));

    test('write in empty storage', () =>
        runWithFakedTimers<void>({ useFakeTimers: true }, async () => {
            const data = new Map<string, string>();
            data.set('foo', 'bar');
            await testObject.updateStorageData(profile, data, StorageTarget.USER);

            assert.strictEqual(storage.items.size, 2);
            assert.deepStrictEqual(loadKeyTargets(storage), { foo: StorageTarget.USER });
            assert.strictEqual(storage.get('foo'), 'bar');
        }));

    test('write in storage with data', () =>
        runWithFakedTimers<void>({ useFakeTimers: true }, async () => {
            Promise.resolve(storage.set('foo', 'bar')).catch(onUnexpectedError);
            Promise.resolve(storage.set(TARGET_KEY, JSON.stringify({ foo: StorageTarget.USER }))).catch(
                onUnexpectedError
            );
            await storage.flush();

            const data = new Map<string, string>();
            data.set('abc', 'xyz');
            await testObject.updateStorageData(profile, data, StorageTarget.MACHINE);

            assert.strictEqual(storage.items.size, 3);
            assert.deepStrictEqual(loadKeyTargets(storage), { foo: StorageTarget.USER, abc: StorageTarget.MACHINE });
            assert.strictEqual(storage.get('foo'), 'bar');
            assert.strictEqual(storage.get('abc'), 'xyz');
        }));

    test('write in storage with data (insert, update, remove)', () =>
        runWithFakedTimers<void>({ useFakeTimers: true }, async () => {
            Promise.resolve(storage.set('foo', 'bar')).catch(onUnexpectedError);
            Promise.resolve(storage.set('abc', 'xyz')).catch(onUnexpectedError);
            Promise.resolve(
                storage.set(TARGET_KEY, JSON.stringify({ foo: StorageTarget.USER, abc: StorageTarget.MACHINE }))
            ).catch(onUnexpectedError);
            await storage.flush();

            const data = new Map<string, string | undefined>();
            data.set('foo', undefined);
            data.set('abc', 'def');
            data.set('var', 'const');
            await testObject.updateStorageData(profile, data, StorageTarget.USER);

            assert.strictEqual(storage.items.size, 3);
            assert.deepStrictEqual(loadKeyTargets(storage), { abc: StorageTarget.USER, var: StorageTarget.USER });
            assert.strictEqual(storage.get('abc'), 'def');
            assert.strictEqual(storage.get('var'), 'const');
        }));
});

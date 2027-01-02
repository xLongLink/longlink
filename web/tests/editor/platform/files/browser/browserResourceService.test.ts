/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { DeferredPromise, timeout } from '@/base/common/async.js';
import { VSBuffer } from '@/base/common/buffer.js';
import { FileAccess } from '@/base/common/network.js';
import { URI } from '@/base/common/uri.js';
import { mock } from '@web/tests/editor/core/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/tests/editor/core/common/utils.js';

import { BrowserResourceService } from '@/platform/files/browser/browserResourceService.js';
import { IFileContent, IFileService } from '@/platform/files/common/files.js';

suite('BrowserResourceService', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    const resource = URI.parse('browser-resource-test://connection/project/style.css?metadata=original#section');

    function createService(read?: () => Promise<VSBuffer>) {
        const reads: URI[] = [];
        const fileService = new (class extends mock<IFileService>() {
            override async readFile(uri: URI): Promise<IFileContent> {
                reads.push(uri);
                return {
                    resource: uri,
                    name: 'style.css',
                    mtime: 0,
                    ctime: 0,
                    size: 3,
                    etag: '',
                    readonly: true,
                    locked: false,
                    executable: false,
                    value: read ? await read() : VSBuffer.fromString('css')
                };
            }
        })();
        const service = store.add(new BrowserResourceService(fileService));
        return { service, reads };
    }

    test('only registered schemes are accessible to the registering service', () => {
        const { service, reads } = createService();
        const other = createService();
        const http = URI.parse('https://example.com/image.png');
        const registration = store.add(service.registerScheme(resource.scheme));

        assert.strictEqual(other.service.resolve(resource), undefined);
        assert.strictEqual(service.resolve(http), undefined);
        assert.strictEqual(FileAccess.uriToBrowserUri(http).toString(), http.toString());
        registration.dispose();

        assert.strictEqual(service.resolve(resource), undefined);
        assert.strictEqual(FileAccess.resolveBrowserUri(resource), undefined);
        assert.deepStrictEqual(reads, []);
        assert.deepStrictEqual(other.reads, []);
    });

    test('shares object URLs and releases them after the last consumer', async () => {
        const { service, reads } = createService();
        store.add(service.registerScheme(resource.scheme));
        const [first, second] = await Promise.all([
            FileAccess.resolveBrowserUri(resource)!,
            FileAccess.resolveBrowserUri(resource)!
        ]);
        store.add(first);
        store.add(second);
        first.dispose();
        await timeout(0);
        const response = await fetch(second.object.toString(true));
        assert.deepStrictEqual(
            {
                same: first.object.toString() === second.object.toString(),
                body: await response.text(),
                mime: response.headers.get('content-type')?.split(';')[0],
                reads: reads.map((uri) => uri.toString())
            },
            { same: true, body: 'css', mime: 'text/css', reads: [resource.toString()] }
        );
        second.dispose();
        await timeout(0);
        await assert.rejects(fetch(second.object.toString(true)));
    });

    test('service disposal releases object URLs and registered browser mappings', async () => {
        const { service } = createService();
        store.add(service.registerScheme(resource.scheme));
        const reference = store.add(await service.resolve(resource)!);
        service.dispose();
        await timeout(0);
        await assert.rejects(fetch(reference.object.toString(true)));
        assert.strictEqual(FileAccess.resolveBrowserUri(resource), undefined);
    });

    test('disposal while reading does not create an object URL', async () => {
        const pending = new DeferredPromise<VSBuffer>();
        const { service } = createService(() => pending.p);
        store.add(service.registerScheme(resource.scheme));
        const resolving = service.resolve(resource)!;
        service.dispose();
        await pending.complete(VSBuffer.fromString('css'));
        await assert.rejects(resolving, /Canceled/);
    });

    test('read failures are propagated rather than cached as successful resources', async () => {
        const { service, reads } = createService(() => {
            return Promise.reject(new Error('Access denied'));
        });
        store.add(service.registerScheme(resource.scheme));
        await assert.rejects(service.resolve(resource)!, /Access denied/);
        await timeout(0);
        await assert.rejects(service.resolve(resource)!, /Access denied/);
        assert.strictEqual(reads.length, 2);
    });
});

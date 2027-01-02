import { expect, test } from 'bun:test';

import { VSBuffer } from '@/base/common/buffer.js';
import { CancellationToken } from '@/base/common/cancellation.js';
import { DisposableStore } from '@/base/common/lifecycle.js';
import { Schemas } from '@/base/common/network.js';
import { basename, joinPath } from '@/base/common/resources.js';
import { URI } from '@/base/common/uri.js';
import { FileService } from '@/platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '@/platform/files/common/inMemoryFilesystemProvider.js';
import type { ILabelService } from '@/platform/label/common/label.js';
import { NullLogService } from '@/platform/log/common/log.js';
import { UriIdentityService } from '@/platform/uriIdentity/common/uriIdentityService.js';
import { BrowserWorkbenchEnvironmentService } from '@/workbench/services/environment/browser/environmentService.js';
import { WorkingCopyHistoryService } from '@/workbench/services/workingCopy/common/workingCopyHistoryService.js';
import { upcastPartial } from '@web/tests/editor/core/common/mock.js';
import { TestConfigurationService } from '@web/tests/editor/platform/configuration/common/testConfigurationService.js';

test('saved history survives reopening and clearing another workspace with the same file URI', async () => {
    const store = new DisposableStore();
    try {
        const log = new NullLogService();
        const files = store.add(new FileService(log));
        for (const scheme of ['vswork', Schemas.vscodeUserData]) {
            store.add(files.registerProvider(scheme, store.add(new InMemoryFileSystemProvider())));
        }
        const identity = store.add(new UriIdentityService(files));
        const resource = URI.parse('vswork://server/file.txt');
        const token = CancellationToken.None;
        const environment = (id: string) =>
            new BrowserWorkbenchEnvironmentService(id, URI.file('/logs'), {}, upcastPartial({}));
        const open = (id: string) =>
            store.add(
                new WorkingCopyHistoryService(
                    files,
                    environment(id),
                    identity,
                    upcastPartial<ILabelService>({ getUriBasenameLabel: basename }),
                    log,
                    new TestConfigurationService()
                )
            );

        const first = open('first');
        await files.writeFile(resource, VSBuffer.fromString('first save'));
        await first.addEntry({ resource }, token);
        const legacy = joinPath(environment('first').userRoamingDataHome, 'History');
        await files.copy(environment('first').localHistoryHome, legacy);

        const settings = joinPath(environment('first').userRoamingDataHome, 'settings.json');
        await files.writeFile(settings, VSBuffer.fromString('{}'));
        await first.addEntry({ resource: settings }, token);
        const settingsHome = joinPath(environment('first').userRoamingDataHome, 'SettingsHistory');
        for (const child of (await files.resolve(settingsHome)).children ?? []) {
            await files.move(child.resource, joinPath(legacy, child.name));
        }
        const second = open('second');
        expect((await second.getAll(token)).map(uri => uri.toString())).toEqual([settings.toString()]);
        expect(await second.getEntries(resource, token)).toEqual([]);
        expect(await second.getEntries(settings, token)).toHaveLength(1);
        await files.writeFile(resource, VSBuffer.fromString('second save'));
        await second.addEntry({ resource }, token);
        await second.removeAll(token);

        expect(await open('second').getAll(token)).toEqual([]);
        const reopened = open('first');
        expect((await reopened.getAll(token)).map(uri => uri.toString())).toEqual([resource.toString()]);
        const entries = await reopened.getEntries(resource, token);
        expect(entries).toHaveLength(1);
        expect((await files.readFile(entries[0].location)).value.toString()).toBe('first save');
        expect((await files.resolve(legacy)).children).toHaveLength(1);
        expect((await files.readFile(resource)).value.toString()).toBe('second save');
    } finally {
        store.dispose();
    }
});

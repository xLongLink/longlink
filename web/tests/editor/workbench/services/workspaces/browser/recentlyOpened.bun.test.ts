import { expect, test } from 'bun:test';
import { DisposableStore } from '@/base/common/lifecycle';
import { URI } from '@/base/common/uri';
import { NullLogService } from '@/platform/log/common/log';
import { StorageScope, StorageTarget } from '@/platform/storage/common/storage';
import { UriIdentityService } from '@/platform/uriIdentity/common/uriIdentityService';
import type { IWorkbenchEnvironmentService } from '@/workbench/services/environment/common/environmentService';
import { BrowserWorkspacesService } from '@/workbench/services/workspaces/browser/workspacesService';
import { Workspace } from '@web/tests/editor/platform/workspace/common/testWorkspace';
import {
    TestContextService,
    TestFileService,
    TestStorageService
} from '@web/tests/editor/workbench/common/workbenchTestServices';

test('Open Recent only reads, updates and clears workspace history', async () => {
    using disposables = new DisposableStore();
    const storage = disposables.add(new TestStorageService());
    const files = disposables.add(new TestFileService());
    const key = 'recently.opened';
    const legacy = JSON.stringify({ entries: [{ fileUri: 'vscode-vfs://host/private.txt' }] });
    storage.store(key, legacy, StorageScope.APPLICATION, StorageTarget.USER);
    const history = (id: string) => disposables.add(
        new BrowserWorkspacesService(
            storage,
            new TestContextService(new Workspace(id)),
            new NullLogService(),
            files,
            {} as IWorkbenchEnvironmentService,
            disposables.add(new UriIdentityService(files))
        )
    );
    const service = history('alice');
    const same = history('alice');
    const other = history('bob');
    let changes = 0;
    disposables.add(service.onDidChangeRecentlyOpened(() => changes++));
    expect(await service.getRecentlyOpened()).toEqual({ files: [], workspaces: [] });

    const fileUri = URI.parse('vswork://host/project/current.txt');
    await service.addRecentlyOpened([{ fileUri }, { folderUri: URI.parse('vswork://host/project') }]);
    expect(changes).toBe(1);
    const recents = await service.getRecentlyOpened();
    expect(recents.workspaces).toEqual([]);
    expect(recents.files.map((file) => file.fileUri.toString())).toEqual([fileUri.toString()]);
    expect((await same.getRecentlyOpened()).files.map(file => file.fileUri.toString())).toEqual([fileUri.toString()]);
    expect((await other.getRecentlyOpened()).files).toEqual([]);

    await service.clearRecentlyOpened();
    expect(changes).toBe(2);
    expect((await same.getRecentlyOpened()).files).toEqual([]);
    expect(storage.get(key, StorageScope.APPLICATION)).toBe(legacy);
});

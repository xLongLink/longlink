// @vitest-environment happy-dom
import { expect, mock, test } from 'bun:test';

import { URI } from '@/base/common/uri.js';
import type { ILanguageService } from '@/editor/common/languages/language.js';
import type { IFileService, IFileStatWithPartialMetadata } from '@/platform/files/common/files.js';
import type { IInstantiationService } from '@/platform/instantiation/common/instantiation.js';
import type { ILabelService } from '@/platform/label/common/label.js';
import { NullLogService } from '@/platform/log/common/log.js';
import type { IWorkspacesService } from '@/platform/workspaces/common/workspaces.js';
import { FileDialogService } from '@/workbench/services/dialogs/browser/fileDialogService.js';
import type { IEditorService } from '@/workbench/services/editor/common/editorService.js';
import type { IHistoryService } from '@/workbench/services/history/common/history.js';
import type { IHostService } from '@/workbench/services/host/browser/host.js';
import type { IPathService } from '@/workbench/services/path/common/pathService.js';
import { upcastPartial } from '@web/tests/editor/core/common/mock.js';

const defaultUri = URI.parse('remote://host/project');
const file = URI.joinPath(defaultUri, 'index.ts');

function dialogs(selection?: URI, isDirectory = false) {
    const showOpenDialog = mock(async () => selection && [selection]);
    const showSaveDialog = mock(async () => selection);
    const openWindow = mock(async () => {});
    const openEditors = mock(async () => []);
    const addRecentlyOpened = mock(async () => {});
    const service = new FileDialogService(
        upcastPartial<IHostService>({ openWindow }),
        upcastPartial({}),
        upcastPartial<IHistoryService>({ getLastActiveFile: () => file }),
        upcastPartial({}),
        upcastPartial<IInstantiationService>({ createInstance: <T>() => ({ showOpenDialog, showSaveDialog }) as T }),
        upcastPartial({}),
        upcastPartial<IFileService>({ stat: async () => upcastPartial<IFileStatWithPartialMetadata>({ isDirectory }) }),
        upcastPartial({}),
        upcastPartial<ILanguageService>({ getSortedRegisteredLanguageNames: () => [] }),
        upcastPartial<IWorkspacesService>({ addRecentlyOpened }),
        upcastPartial<ILabelService>({ getUriLabel: uri => uri.path }),
        upcastPartial<IPathService>({ defaultUriScheme: 'remote' }),
        upcastPartial<IEditorService>({ openEditors }),
        new NullLogService()
    );
    return { service, showOpenDialog, showSaveDialog, openWindow, openEditors, addRecentlyOpened };
}

test('a file opens pinned with trust validation using the last active directory', async () => {
    // Arrange
    const { service, showOpenDialog, openEditors, openWindow } = dialogs(file);

    // Act
    await service.pickFileAndOpen({ availableFileSystems: ['file'] });

    // Assert
    expect(showOpenDialog).toHaveBeenCalledWith(
        expect.objectContaining({ defaultUri, availableFileSystems: ['remote'] })
    );
    expect(openEditors).toHaveBeenCalledWith(
        [expect.objectContaining({ resource: file, options: expect.objectContaining({ pinned: true }) })],
        undefined,
        { validateTrust: true }
    );
    expect(openWindow).not.toHaveBeenCalled();
});

test('the mixed picker respects an explicit new window and authority for files', async () => {
    // Arrange
    const { service, openWindow, openEditors, addRecentlyOpened } = dialogs(file);
    const options = { forceNewWindow: true, remoteAuthority: 'host' };

    // Act
    await service.pickFileFolderAndOpen({ defaultUri, ...options });

    // Assert
    expect(openWindow).toHaveBeenCalledWith([{ fileUri: file }], options);
    expect(openEditors).not.toHaveBeenCalled();
    expect(addRecentlyOpened).toHaveBeenCalledTimes(1);
});

test('the mixed picker opens directories through the host without recording a file', async () => {
    // Arrange
    const { service, openWindow, addRecentlyOpened } = dialogs(defaultUri, true);
    const options = { forceNewWindow: false, remoteAuthority: null };

    // Act
    await service.pickFileFolderAndOpen({ defaultUri, ...options });

    // Assert
    expect(openWindow).toHaveBeenCalledWith([{ folderUri: defaultUri }], options);
    expect(addRecentlyOpened).not.toHaveBeenCalled();
});

test('cancelled Save As honors the first explicit filesystem and leaves recents alone', async () => {
    // Arrange
    const { service, showSaveDialog, addRecentlyOpened } = dialogs();

    // Act
    const result = await service.pickFileToSave(file, ['custom', 'remote']);

    // Assert
    expect(result).toBeUndefined();
    expect(showSaveDialog).toHaveBeenCalledWith(
        expect.objectContaining({ defaultUri: file, availableFileSystems: ['custom'] })
    );
    expect(addRecentlyOpened).not.toHaveBeenCalled();
});

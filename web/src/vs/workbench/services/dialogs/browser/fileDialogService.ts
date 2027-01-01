/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getActiveWindow, triggerDownload, triggerUpload } from '@/vs/base/browser/dom.js';
import { VSBuffer } from '@/vs/base/common/buffer.js';
import { memoize } from '@/vs/base/common/decorators.js';
import { getErrorMessage, onUnexpectedError } from '@/vs/base/common/errors.js';
import { Iterable } from '@/vs/base/common/iterator.js';
import { getMediaOrTextMime } from '@/vs/base/common/mime.js';
import { Schemas } from '@/vs/base/common/network.js';
import { basename } from '@/vs/base/common/resources.js';
import Severity from '@/vs/base/common/severity.js';
import { URI } from '@/vs/base/common/uri.js';
import { localize } from '@/vs/nls.js';
import { EmbeddedCodeEditorWidget } from '@/vs/editor/browser/widget/codeEditor/embeddedCodeEditorWidget.js';
import {
    FileFilter,
    IFileDialogService,
    IOpenDialogOptions,
    IPickAndOpenOptions,
    IPromptButton,
    ISaveDialogOptions
} from '@/vs/platform/dialogs/common/dialogs.js';
import { extractFileListData } from '@/vs/platform/dnd/browser/dnd.js';
import { HTMLFileSystemProvider } from '@/vs/platform/files/browser/htmlFileSystemProvider.js';
import { WebFileSystemAccess } from '@/vs/platform/files/browser/webFileSystemAccess.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';

import { AbstractFileDialogService } from '@/vs/workbench/services/dialogs/browser/abstractFileDialogService.js';

export class FileDialogService extends AbstractFileDialogService implements IFileDialogService {
    private get needsProject() {
        const options = this.environmentService.options;
        return options?.platformAccount && !options.workspaceFileSystem;
    }

    @memoize
    private get fileSystemProvider(): HTMLFileSystemProvider {
        return this.fileService.getProvider(Schemas.file) as HTMLFileSystemProvider;
    }

    async pickFileFolderAndOpen(options: IPickAndOpenOptions): Promise<void> {
        if (this.needsProject) return this.commandService.executeCommand<void>('vswork.projects');
        const schema = this.getFileSystemSchema(options);

        if (!options.defaultUri) {
            options.defaultUri = await this.defaultFilePath(schema);
        }

        if (this.shouldUseSimplified(schema)) {
            return super.pickFileFolderAndOpenSimplified(schema, options, false);
        }

        throw new Error(
            localize('pickFolderAndOpen', "Can't open folders, try adding a folder to the workspace instead.")
        );
    }

    protected override addFileSchemaIfNeeded(schema: string, isFolder: boolean): string[] {
        return schema === Schemas.untitled
            ? [Schemas.file]
            : schema !== Schemas.file && (!isFolder || schema !== Schemas.vscodeRemote)
              ? [schema, Schemas.file]
              : [schema];
    }

    async pickFileAndOpen(options: IPickAndOpenOptions): Promise<void> {
        if (this.needsProject) return this.commandService.executeCommand<void>('vswork.projects');
        const schema = this.getFileSystemSchema(options);

        if (!options.defaultUri) {
            options.defaultUri = await this.defaultFilePath(schema);
        }

        if (this.shouldUseSimplified(schema)) {
            return super.pickFileAndOpenSimplified(schema, options, false);
        }

        const activeWindow = getActiveWindow();
        if (!WebFileSystemAccess.supported(activeWindow)) {
            return this.showUnsupportedBrowserWarning('open');
        }

        let fileHandle: FileSystemHandle | undefined;
        try {
            [fileHandle] = await activeWindow.showOpenFilePicker({ multiple: false });
        } catch {
            return; // `showOpenFilePicker` will throw an error when the user cancels
        }

        if (!WebFileSystemAccess.isFileSystemFileHandle(fileHandle)) {
            return;
        }

        const uri = await this.fileSystemProvider.registerFileHandle(fileHandle);

        this.addFileToRecentlyOpened(uri);

        await this.openerService.open(uri, { fromUserGesture: true, editorOptions: { pinned: true } });
    }

    async pickFolderAndOpen(options: IPickAndOpenOptions): Promise<void> {
        if (this.needsProject) return this.commandService.executeCommand<void>('vswork.projects');
        const schema = this.getFileSystemSchema(options);

        if (!options.defaultUri) {
            options.defaultUri = await this.defaultFolderPath(schema);
        }

        if (this.shouldUseSimplified(schema)) {
            return super.pickFolderAndOpenSimplified(schema, options);
        }

        throw new Error(
            localize('pickFolderAndOpen', "Can't open folders, try adding a folder to the workspace instead.")
        );
    }

    async pickWorkspaceAndOpen(options: IPickAndOpenOptions): Promise<void> {
        if (this.needsProject) return this.commandService.executeCommand<void>('vswork.projects');
        options.availableFileSystems = this.getWorkspaceAvailableFileSystems(options);
        const schema = this.getFileSystemSchema(options);

        if (!options.defaultUri) {
            options.defaultUri = await this.defaultWorkspacePath(schema);
        }

        if (this.shouldUseSimplified(schema)) {
            return super.pickWorkspaceAndOpenSimplified(schema, options);
        }

        throw new Error(
            localize('pickWorkspaceAndOpen', "Can't open workspaces, try adding a folder to the workspace instead.")
        );
    }

    async pickFileToSave(defaultUri: URI, availableFileSystems?: string[]): Promise<URI | undefined> {
        if (this.needsProject) return this.commandService.executeCommand<undefined>('vswork.projects');
        const schema = this.getFileSystemSchema({ defaultUri, availableFileSystems });

        const options = this.getPickFileToSaveDialogOptions(defaultUri, availableFileSystems);
        if (this.shouldUseSimplified(schema)) {
            return super.pickFileToSaveSimplified(schema, options);
        }

        const activeWindow = getActiveWindow();
        if (!WebFileSystemAccess.supported(activeWindow)) {
            return this.showUnsupportedBrowserWarning('save');
        }

        let fileHandle: FileSystemHandle | undefined;
        const startIn = Iterable.first(this.fileSystemProvider.directories);

        try {
            fileHandle = await activeWindow.showSaveFilePicker({
                types: this.getFilePickerTypes(options.filters),
                ...{ suggestedName: basename(defaultUri), startIn }
            });
        } catch {
            return; // `showSaveFilePicker` will throw an error when the user cancels
        }

        if (!WebFileSystemAccess.isFileSystemFileHandle(fileHandle)) {
            return undefined;
        }

        return this.fileSystemProvider.registerFileHandle(fileHandle);
    }

    private getFilePickerTypes(filters?: FileFilter[]): FilePickerAcceptType[] | undefined {
        return filters
            ?.filter((filter) => {
                return !(
                    filter.extensions.length === 1 &&
                    (filter.extensions[0] === '*' || filter.extensions[0] === '')
                );
            })
            .map((filter): FilePickerAcceptType => {
                const accept: Record<MIMEType, FileExtension[]> = {};
                const extensions = filter.extensions.filter(
                    (ext) => ext.indexOf('-') < 0 && ext.indexOf('*') < 0 && ext.indexOf('_') < 0
                );
                accept[(getMediaOrTextMime(`fileName.${filter.extensions[0]}`) ?? 'text/plain') as MIMEType] =
                    extensions.map((ext) => (ext.startsWith('.') ? ext : `.${ext}`)) as FileExtension[];
                return { description: filter.name, accept };
            });
    }

    async showSaveDialog(options: ISaveDialogOptions): Promise<URI | undefined> {
        if (this.needsProject) return this.commandService.executeCommand<undefined>('vswork.projects');
        const schema = this.getFileSystemSchema(options);

        if (this.shouldUseSimplified(schema)) {
            return super.showSaveDialogSimplified(schema, options);
        }

        const activeWindow = getActiveWindow();
        if (!WebFileSystemAccess.supported(activeWindow)) {
            return this.showUnsupportedBrowserWarning('save');
        }

        let fileHandle: FileSystemHandle | undefined;
        const startIn = Iterable.first(this.fileSystemProvider.directories);

        try {
            fileHandle = await activeWindow.showSaveFilePicker({
                types: this.getFilePickerTypes(options.filters),
                ...(options.defaultUri ? { suggestedName: basename(options.defaultUri) } : undefined),
                ...{ startIn }
            });
        } catch {
            return undefined; // `showSaveFilePicker` will throw an error when the user cancels
        }

        if (!WebFileSystemAccess.isFileSystemFileHandle(fileHandle)) {
            return undefined;
        }

        return this.fileSystemProvider.registerFileHandle(fileHandle);
    }

    async showOpenDialog(options: IOpenDialogOptions): Promise<URI[] | undefined> {
        if (this.needsProject) return this.commandService.executeCommand<undefined>('vswork.projects');
        const schema = this.getFileSystemSchema(options);

        if (this.shouldUseSimplified(schema)) {
            return super.showOpenDialogSimplified(schema, options);
        }

        const activeWindow = this.getFilePickerWindow();
        if (!WebFileSystemAccess.supported(activeWindow)) {
            return this.showUnsupportedBrowserWarning('open');
        }

        const uris: URI[] = [];
        const startIn = (await this.getFilePickerStartIn(options.defaultUri)) ?? 'documents';

        try {
            if (options.canSelectFiles) {
                const handles = await activeWindow.showOpenFilePicker({
                    multiple: options.canSelectMany ?? false,
                    types: this.getFilePickerTypes(options.filters),
                    ...{ startIn }
                });
                for (const handle of handles) {
                    if (WebFileSystemAccess.isFileSystemFileHandle(handle)) {
                        uris.push(await this.fileSystemProvider.registerFileHandle(handle));
                    }
                }
            } else {
                const handle = await activeWindow.showDirectoryPicker({ ...{ startIn } });
                uris.push(await this.fileSystemProvider.registerDirectoryHandle(handle));
            }
        } catch {
            // ignore - `showOpenFilePicker` / `showDirectoryPicker` will throw an error when the user cancels
        }

        return uris.length ? uris : undefined;
    }

    protected getFilePickerWindow(): Window & typeof globalThis {
        return getActiveWindow();
    }

    private async getFilePickerStartIn(defaultUri: URI | undefined): Promise<FileSystemDirectoryHandle | undefined> {
        if (defaultUri) {
            try {
                const handle = await this.fileSystemProvider.getDirectoryHandle(defaultUri);
                if (handle) {
                    return handle;
                }
            } catch (error) {
                this.logService.debug(
                    `[FileDialogService] Failed to resolve default URI to a directory handle: ${getErrorMessage(error)}`
                );
            }
        }

        return Iterable.first(this.fileSystemProvider.directories);
    }

    private async showUnsupportedBrowserWarning(context: 'save' | 'open'): Promise<undefined> {
        // When saving, try to just download the contents
        // of the active text editor if any as a workaround
        if (context === 'save') {
            const activeCodeEditor = this.codeEditorService.getActiveCodeEditor();
            if (!(activeCodeEditor instanceof EmbeddedCodeEditorWidget)) {
                const activeTextModel = activeCodeEditor?.getModel();
                if (activeTextModel) {
                    triggerDownload(
                        VSBuffer.fromString(activeTextModel.getValue()).buffer,
                        basename(activeTextModel.uri)
                    );
                    return;
                }
            }
        }

        // Otherwise inform the user about options

        const buttons: IPromptButton<void>[] = [
            {
                label: localize({ key: 'openRemote', comment: ['&& denotes a mnemonic'] }, '&&Open Remote...'),
                run: async () => {
                    await this.commandService.executeCommand('workbench.action.remote.showMenu');
                }
            },
            {
                label: localize({ key: 'learnMore', comment: ['&& denotes a mnemonic'] }, '&&Learn More'),
                run: async () => {
                    await this.openerService.open('https://aka.ms/VSCodeWebLocalFileSystemAccess');
                }
            }
        ];
        if (context === 'open') {
            buttons.push({
                label: localize({ key: 'openFiles', comment: ['&& denotes a mnemonic'] }, 'Open &&Files...'),
                run: async () => {
                    const files = await triggerUpload();
                    if (files) {
                        const filesData = (
                            await this.instantiationService.invokeFunction((accessor) =>
                                extractFileListData(accessor, files)
                            )
                        ).filter((fileData) => !fileData.isDirectory);
                        if (filesData.length > 0) {
                            this.editorService
                                .openEditors(
                                    filesData.map((fileData) => {
                                        return {
                                            resource: fileData.resource,
                                            contents: fileData.contents?.toString(),
                                            options: { pinned: true }
                                        };
                                    })
                                )
                                ?.catch(onUnexpectedError);
                        }
                    }
                }
            });
        }

        await this.dialogService.prompt({
            type: Severity.Warning,
            message: localize('unsupportedBrowserMessage', 'Opening Local Folders is Unsupported'),
            detail: localize(
                'unsupportedBrowserDetail',
                "Your browser doesn't support opening local folders.\nYou can either open single files or open a remote repository."
            ),
            buttons
        });

        return undefined;
    }

    private shouldUseSimplified(scheme: string): boolean {
        return ![Schemas.file, Schemas.vscodeUserData, Schemas.tmp].includes(scheme);
    }
}

registerSingleton(IFileDialogService, FileDialogService, InstantiationType.Delayed);

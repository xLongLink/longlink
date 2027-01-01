/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '@/vs/base/common/uri.js';
import {
    IFileDialogService,
    IOpenDialogOptions,
    IPickAndOpenOptions,
    ISaveDialogOptions
} from '@/vs/platform/dialogs/common/dialogs.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';

import { AbstractFileDialogService } from '@/vs/workbench/services/dialogs/browser/abstractFileDialogService.js';

export class FileDialogService extends AbstractFileDialogService implements IFileDialogService {
    private get needsProject() {
        const options = this.environmentService.options;
        return options?.platformAccount && !options.workspaceFileSystem;
    }

    async pickFileFolderAndOpen(options: IPickAndOpenOptions): Promise<void> {
        if (this.needsProject) return this.commandService.executeCommand<void>('vswork.projects');
        const schema = this.getFileSystemSchema(options);

        if (!options.defaultUri) {
            options.defaultUri = await this.defaultFilePath(schema);
        }

        return super.pickFileFolderAndOpenSimplified(schema, options, false);
    }

    async pickFileAndOpen(options: IPickAndOpenOptions): Promise<void> {
        if (this.needsProject) return this.commandService.executeCommand<void>('vswork.projects');
        const schema = this.getFileSystemSchema(options);

        if (!options.defaultUri) {
            options.defaultUri = await this.defaultFilePath(schema);
        }

        return super.pickFileAndOpenSimplified(schema, options, false);
    }

    async pickFolderAndOpen(options: IPickAndOpenOptions): Promise<void> {
        if (this.needsProject) return this.commandService.executeCommand<void>('vswork.projects');
        const schema = this.getFileSystemSchema(options);

        if (!options.defaultUri) {
            options.defaultUri = await this.defaultFolderPath(schema);
        }

        return super.pickFolderAndOpenSimplified(schema, options);
    }

    async pickWorkspaceAndOpen(options: IPickAndOpenOptions): Promise<void> {
        if (this.needsProject) return this.commandService.executeCommand<void>('vswork.projects');
        const schema = this.getFileSystemSchema(options);

        if (!options.defaultUri) {
            options.defaultUri = await this.defaultWorkspacePath(schema);
        }

        return super.pickWorkspaceAndOpenSimplified(schema, options);
    }

    async pickFileToSave(defaultUri: URI, availableFileSystems?: string[]): Promise<URI | undefined> {
        if (this.needsProject) return this.commandService.executeCommand<undefined>('vswork.projects');
        const schema = this.getFileSystemSchema({ defaultUri, availableFileSystems });

        const options = this.getPickFileToSaveDialogOptions(defaultUri, availableFileSystems);
        return super.pickFileToSaveSimplified(schema, options);
    }

    async showSaveDialog(options: ISaveDialogOptions): Promise<URI | undefined> {
        if (this.needsProject) return this.commandService.executeCommand<undefined>('vswork.projects');
        const schema = this.getFileSystemSchema(options);

        return super.showSaveDialogSimplified(schema, options);
    }

    async showOpenDialog(options: IOpenDialogOptions): Promise<URI[] | undefined> {
        if (this.needsProject) return this.commandService.executeCommand<undefined>('vswork.projects');
        const schema = this.getFileSystemSchema(options);

        return super.showOpenDialogSimplified(schema, options);
    }
}

registerSingleton(IFileDialogService, FileDialogService, InstantiationType.Delayed);

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { coalesce, distinct } from '@/base/common/arrays.js';
import { onUnexpectedError } from '@/base/common/errors.js';
import { Schemas } from '@/base/common/network.js';
import { isAbsolute as localPathIsAbsolute, normalize as localPathNormalize } from '@/base/common/path.js';
import * as resources from '@/base/common/resources.js';
import Severity from '@/base/common/severity.js';
import { format, trim } from '@/base/common/strings.js';
import { URI } from '@/base/common/uri.js';
import * as nls from '@/nls.js';
import { ILanguageService } from '@/editor/common/languages/language.js';
import { PLAINTEXT_EXTENSION } from '@/editor/common/languages/modesRegistry.js';
import { IConfigurationService } from '@/platform/configuration/common/configuration.js';
import {
    ConfirmResult,
    FileFilter,
    getFileNamesMessage,
    IDialogService,
    IFileDialogService,
    IOpenDialogOptions,
    IPickAndOpenOptions,
    ISaveDialogOptions
} from '@/platform/dialogs/common/dialogs.js';
import { EditorOpenSource } from '@/platform/editor/common/editor.js';
import { IFileService } from '@/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@/platform/instantiation/common/extensions.js';
import { IInstantiationService } from '@/platform/instantiation/common/instantiation.js';
import { ILabelService } from '@/platform/label/common/label.js';
import { ILogService } from '@/platform/log/common/log.js';
import { isFileToOpen, IWindowOpenable } from '@/platform/window/common/window.js';
import {
    isSavedWorkspace,
    isTemporaryWorkspace,
    IWorkspaceContextService,
    WorkbenchState,
    WORKSPACE_EXTENSION
} from '@/platform/workspace/common/workspace.js';
import { IWorkspacesService } from '@/platform/workspaces/common/workspaces.js';

import { IEditorService } from '@/workbench/services/editor/common/editorService.js';
import { IBrowserWorkbenchEnvironmentService } from '@/workbench/services/environment/browser/environmentService.js';
import { IHistoryService } from '@/workbench/services/history/common/history.js';
import { IHostService } from '@/workbench/services/host/browser/host.js';
import { IPathService } from '@/workbench/services/path/common/pathService.js';
import { SimpleFileDialog } from '@/ui/workbench/services/dialogs/simpleFileDialog.js';

export class FileDialogService implements IFileDialogService {
    declare readonly _serviceBrand: undefined;

    constructor(
        @IHostService private readonly hostService: IHostService,
        @IWorkspaceContextService private readonly contextService: IWorkspaceContextService,
        @IHistoryService private readonly historyService: IHistoryService,
        @IBrowserWorkbenchEnvironmentService
        private readonly environmentService: IBrowserWorkbenchEnvironmentService,
        @IInstantiationService private readonly instantiationService: IInstantiationService,
        @IConfigurationService private readonly configurationService: IConfigurationService,
        @IFileService private readonly fileService: IFileService,
        @IDialogService private readonly dialogService: IDialogService,
        @ILanguageService private readonly languageService: ILanguageService,
        @IWorkspacesService private readonly workspacesService: IWorkspacesService,
        @ILabelService private readonly labelService: ILabelService,
        @IPathService private readonly pathService: IPathService,
        @IEditorService private readonly editorService: IEditorService,
        @ILogService private readonly logService: ILogService,
    ) {}

    async defaultFilePath(
        schemeFilter = this.pathService.defaultUriScheme,
        authorityFilter = this.environmentService.remoteAuthority
    ): Promise<URI> {
        // Check for last active file first...
        let candidate = this.historyService.getLastActiveFile(schemeFilter, authorityFilter);

        // ...then for last active file root
        if (!candidate) {
            candidate = this.historyService.getLastActiveWorkspaceRoot(schemeFilter, authorityFilter);
            if (candidate) {
                this.logService.debug(
                    `[FileDialogService] Default file path using last active workspace root: ${String(candidate)}`
                );
            }
        } else {
            this.logService.debug(
                `[FileDialogService] Default file path using parent of last active file: ${String(candidate)}`
            );
            candidate = resources.dirname(candidate);
        }

        if (!candidate) {
            candidate = await this.preferredHome(schemeFilter);
            this.logService.debug(`[FileDialogService] Default file path using preferred home: ${String(candidate)}`);
        }

        return candidate;
    }

    async defaultFolderPath(
        schemeFilter = this.pathService.defaultUriScheme,
        authorityFilter = this.environmentService.remoteAuthority
    ): Promise<URI> {
        // Check for last active file root first...
        let candidate = this.historyService.getLastActiveWorkspaceRoot(schemeFilter, authorityFilter);

        // ...then for last active file
        if (!candidate) {
            candidate = this.historyService.getLastActiveFile(schemeFilter, authorityFilter);
            if (candidate) {
                this.logService.debug(
                    `[FileDialogService] Default folder path using parent of last active file: ${String(candidate)}`
                );
            }
        } else {
            this.logService.debug(
                `[FileDialogService] Default folder path using last active workspace root: ${String(candidate)}`
            );
        }

        if (!candidate) {
            const preferredHome = await this.preferredHome(schemeFilter);
            this.logService.debug(
                `[FileDialogService] Default folder path using preferred home: ${String(preferredHome)}`
            );
            return preferredHome;
        }

        return resources.dirname(candidate);
    }

    async preferredHome(schemeFilter = this.pathService.defaultUriScheme): Promise<URI> {
        const preferLocal = schemeFilter === Schemas.file;
        const preferredHomeConfig = this.configurationService.inspect<string>('files.dialog.defaultPath');
        const preferredHomeCandidate = preferLocal
            ? preferredHomeConfig.userLocalValue
            : preferredHomeConfig.userRemoteValue;
        this.logService.debug(
            `[FileDialogService] Preferred home: preferLocal=${preferLocal}, userLocalValue=${preferredHomeConfig.userLocalValue}, userRemoteValue=${preferredHomeConfig.userRemoteValue}`
        );
        if (preferredHomeCandidate) {
            const isPreferredHomeCandidateAbsolute = preferLocal
                ? localPathIsAbsolute(preferredHomeCandidate)
                : (await this.pathService.path).isAbsolute(preferredHomeCandidate);
            if (isPreferredHomeCandidateAbsolute) {
                const preferredHomeNormalized = preferLocal
                    ? localPathNormalize(preferredHomeCandidate)
                    : (await this.pathService.path).normalize(preferredHomeCandidate);
                const preferredHome = resources.toLocalResource(
                    await this.pathService.fileURI(preferredHomeNormalized),
                    this.environmentService.remoteAuthority,
                    this.pathService.defaultUriScheme
                );
                if (await this.fileService.exists(preferredHome)) {
                    this.logService.debug(
                        `[FileDialogService] Preferred home using files.dialog.defaultPath setting: ${String(preferredHome)}`
                    );
                    return preferredHome;
                }
                this.logService.debug(
                    `[FileDialogService] Preferred home files.dialog.defaultPath path does not exist: ${String(preferredHome)}`
                );
            } else {
                this.logService.debug(
                    `[FileDialogService] Preferred home files.dialog.defaultPath is not absolute: ${preferredHomeCandidate}`
                );
            }
        }

        const userHome = this.pathService.userHome({ preferLocal });
        this.logService.debug(format('[FileDialogService] Preferred home using user home: {0}', userHome));
        return userHome;
    }

    async defaultWorkspacePath(schemeFilter = this.pathService.defaultUriScheme): Promise<URI> {
        let defaultWorkspacePath: URI | undefined;

        // Check for current workspace config file first...
        if (this.contextService.getWorkbenchState() === WorkbenchState.WORKSPACE) {
            const configuration = this.contextService.getWorkspace().configuration;
            if (
                configuration?.scheme === schemeFilter &&
                isSavedWorkspace(configuration, this.environmentService) &&
                !isTemporaryWorkspace(configuration)
            ) {
                defaultWorkspacePath = resources.dirname(configuration);
            }
        }

        // ...then fallback to default file path
        if (!defaultWorkspacePath) {
            defaultWorkspacePath = await this.defaultFilePath(schemeFilter);
        }

        return defaultWorkspacePath;
    }

    async showSaveConfirm(fileNamesOrResources: (string | URI)[]): Promise<ConfirmResult> {
        if (this.skipDialogs()) {
            this.logService.trace('FileDialogService: refused to show save confirmation dialog in tests.');

            // no veto when we are in extension dev testing mode because we cannot assume we run interactive
            return ConfirmResult.DONT_SAVE;
        }

        return this.doShowSaveConfirm(fileNamesOrResources);
    }

    private skipDialogs(): boolean {
        if (this.environmentService.enableSmokeTestDriver) {
            this.logService.warn('DialogService: Dialog requested during smoke test.');
        }
        // integration tests
        return this.environmentService.isExtensionDevelopment && !!this.environmentService.extensionTestsLocationURI;
    }

    private async doShowSaveConfirm(fileNamesOrResources: (string | URI)[]): Promise<ConfirmResult> {
        if (fileNamesOrResources.length === 0) {
            return ConfirmResult.DONT_SAVE;
        }

        let message: string;
        let detail = nls.localize('saveChangesDetail', "Your changes will be lost if you don't save them.");
        if (fileNamesOrResources.length === 1) {
            message = nls.localize(
                'saveChangesMessage',
                'Do you want to save the changes you made to {0}?',
                typeof fileNamesOrResources[0] === 'string'
                    ? fileNamesOrResources[0]
                    : resources.basename(fileNamesOrResources[0])
            );
        } else {
            message = nls.localize(
                'saveChangesMessages',
                'Do you want to save the changes to the following {0} files?',
                fileNamesOrResources.length
            );
            detail = getFileNamesMessage(fileNamesOrResources) + '\n' + detail;
        }

        const { result } = await this.dialogService.prompt<ConfirmResult>({
            type: Severity.Warning,
            message,
            detail,
            buttons: [
                {
                    label:
                        fileNamesOrResources.length > 1
                            ? nls.localize({ key: 'saveAll', comment: ['&& denotes a mnemonic'] }, '&&Save All')
                            : nls.localize({ key: 'save', comment: ['&& denotes a mnemonic'] }, '&&Save'),
                    run: () => ConfirmResult.SAVE
                },
                {
                    label: nls.localize({ key: 'dontSave', comment: ['&& denotes a mnemonic'] }, "Do&&n't Save"),
                    run: () => ConfirmResult.DONT_SAVE
                }
            ],
            cancelButton: { run: () => ConfirmResult.CANCEL }
        });

        return result;
    }

    async pickFileFolderAndOpen(options: IPickAndOpenOptions): Promise<void> {
        const scheme = this.getFileSystemScheme(options);
        options.defaultUri ??= await this.defaultFilePath(scheme);
        const uri = await this.pickSingle({
            canSelectFiles: true,
            canSelectFolders: true,
            defaultUri: options.defaultUri,
            title: nls.localize('openFileOrFolder.title', 'Open File or Folder'),
            availableFileSystems: [scheme]
        });
        if (uri) {
            const stat = await this.fileService.stat(uri);
            await this.openSelection(stat.isDirectory ? { folderUri: uri } : { fileUri: uri }, options);
        }
    }

    async pickFileAndOpen(options: IPickAndOpenOptions): Promise<void> {
        const scheme = this.getFileSystemScheme(options);
        options.defaultUri ??= await this.defaultFilePath(scheme);
        const uri = await this.pickSingle({
            canSelectFiles: true,
            canSelectFolders: false,
            defaultUri: options.defaultUri,
            title: nls.localize('openFile.title', 'Open File'),
            availableFileSystems: [scheme]
        });
        if (uri) {
            await this.openSelection({ fileUri: uri }, options);
        }
    }

    private async openSelection(selection: IWindowOpenable, options: IPickAndOpenOptions): Promise<void> {
        if (isFileToOpen(selection)) {
            this.addFileToRecentlyOpened(selection.fileUri);
            if (!options.forceNewWindow) {
                await this.editorService.openEditors(
                    [{ resource: selection.fileUri, options: { source: EditorOpenSource.USER, pinned: true } }],
                    undefined,
                    { validateTrust: true }
                );
                return;
            }
        }
        await this.hostService.openWindow([selection], {
            forceNewWindow: options.forceNewWindow,
            remoteAuthority: options.remoteAuthority
        });
    }

    private addFileToRecentlyOpened(uri: URI): void {
        this.workspacesService
            .addRecentlyOpened([
                { fileUri: uri, label: this.labelService.getUriLabel(uri, { appendWorkspaceSuffix: true }) }
            ])
            ?.catch(onUnexpectedError);
    }

    async pickFolderAndOpen(options: IPickAndOpenOptions): Promise<void> {
        const scheme = this.getFileSystemScheme(options);
        options.defaultUri ??= await this.defaultFolderPath(scheme);
        const uri = await this.pickSingle({
            canSelectFiles: false,
            canSelectFolders: true,
            defaultUri: options.defaultUri,
            title: nls.localize('openFolder.title', 'Open Folder'),
            availableFileSystems: [scheme]
        });
        if (uri) {
            await this.openSelection({ folderUri: uri }, options);
        }
    }

    async pickWorkspaceAndOpen(options: IPickAndOpenOptions): Promise<void> {
        const scheme = this.getFileSystemScheme(options);
        options.defaultUri ??= await this.defaultWorkspacePath(scheme);
        const uri = await this.pickSingle({
            canSelectFiles: true,
            canSelectFolders: false,
            defaultUri: options.defaultUri,
            title: nls.localize('openWorkspace.title', 'Open Workspace from File'),
            filters: [{ name: nls.localize('filterName.workspace', 'Workspace'), extensions: [WORKSPACE_EXTENSION] }],
            availableFileSystems: [scheme]
        });
        if (uri) {
            await this.openSelection({ workspaceUri: uri }, options);
        }
    }

    private async pickSingle(options: IOpenDialogOptions): Promise<URI | undefined> {
        const dialog = this.instantiationService.createInstance(SimpleFileDialog);
        const uris = await dialog.showOpenDialog({ ...options, canSelectMany: false });
        return uris?.[0];
    }

    async pickFileToSave(defaultUri: URI, availableFileSystems?: string[]): Promise<URI | undefined> {
        const uri = await this.showSaveDialog({
            defaultUri,
            availableFileSystems,
            title: nls.localize('saveFileAs.title', 'Save As'),
            filters: this.getSaveFilters(defaultUri)
        });

        if (uri) {
            this.addFileToRecentlyOpened(uri);
        }

        return uri;
    }

    async showSaveDialog(options: ISaveDialogOptions): Promise<URI | undefined> {
        options.availableFileSystems = [this.getFileSystemScheme(options)];
        return this.instantiationService.createInstance(SimpleFileDialog).showSaveDialog(options);
    }

    async showOpenDialog(options: IOpenDialogOptions): Promise<URI[] | undefined> {
        options.availableFileSystems = [this.getFileSystemScheme(options)];
        return this.instantiationService.createInstance(SimpleFileDialog).showOpenDialog(options);
    }

    private getFileSystemScheme(options: { availableFileSystems?: readonly string[]; defaultUri?: URI }): string {
        const scheme = options.availableFileSystems?.[0] || (options.defaultUri?.scheme ?? this.pathService.defaultUriScheme);
        return scheme === Schemas.file || scheme === Schemas.untitled ? this.pathService.defaultUriScheme : scheme;
    }

    private getSaveFilters(defaultUri: URI): FileFilter[] {
        // Build the file filter by using our known languages
        const ext = resources.extname(defaultUri);
        let matchingFilter: FileFilter | undefined;

        const registeredLanguageNames = this.languageService.getSortedRegisteredLanguageNames();
        const registeredLanguageFilters: FileFilter[] = coalesce(
            registeredLanguageNames.map(({ languageName, languageId }) => {
                const extensions = this.languageService.getExtensions(languageId);
                if (!extensions.length) {
                    return null;
                }

                const filter: FileFilter = {
                    name: languageName,
                    extensions: distinct(extensions)
                        .slice(0, 10)
                        .map((e) => trim(e, '.'))
                };

                // https://github.com/microsoft/vscode/issues/115860
                const extOrPlaintext = ext || PLAINTEXT_EXTENSION;
                if (!matchingFilter && extensions.includes(extOrPlaintext)) {
                    matchingFilter = filter;

                    // The selected extension must be in the set of extensions that are in the filter list that is sent to the save dialog.
                    // If it isn't, add it manually. https://github.com/microsoft/vscode/issues/147657
                    const trimmedExt = trim(extOrPlaintext, '.');
                    if (!filter.extensions.includes(trimmedExt)) {
                        filter.extensions.unshift(trimmedExt);
                    }

                    return null; // first matching filter will be added to the top
                }

                return filter;
            })
        );

        // We have no matching filter, e.g. because the language
        // is unknown. We still add the extension to the list of
        // filters though so that it can be picked
        // (https://github.com/microsoft/vscode/issues/96283)
        if (!matchingFilter && ext) {
            matchingFilter = { name: trim(ext, '.').toUpperCase(), extensions: [trim(ext, '.')] };
        }

        // Order of filters is
        // - All Files (we MUST do this to fix macOS issue https://github.com/microsoft/vscode/issues/102713)
        // - File Extension Match (if any)
        // - All Languages
        // - No Extension
        return coalesce([
            { name: nls.localize('allFiles', 'All Files'), extensions: ['*'] },
            matchingFilter,
            ...registeredLanguageFilters,
            { name: nls.localize('noExt', 'No Extension'), extensions: [''] }
        ]);
    }
}

registerSingleton(IFileDialogService, FileDialogService, InstantiationType.Delayed);

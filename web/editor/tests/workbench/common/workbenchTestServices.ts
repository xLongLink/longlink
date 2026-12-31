/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise, DeferredPromise, timeout } from '@vswork/core/common/async.js';
import { bufferToStream, readableToBuffer, VSBuffer, VSBufferReadable } from '@vswork/core/common/buffer.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { IMarkdownString } from '@vswork/core/common/htmlContent.js';
import { Iterable } from '@vswork/core/common/iterator.js';
import { Disposable, IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { ResourceMap, ResourceSet } from '@vswork/core/common/map.js';
import { Schemas } from '@vswork/core/common/network.js';
import { join } from '@vswork/core/common/path.js';
import { isLinux, isMacintosh } from '@vswork/core/common/platform.js';
import { basename, isEqual, isEqualAuthority, isEqualOrParent } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { ITextResourcePropertiesService } from '@vswork/editor/common/services/textResourceConfiguration.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IResourceEditorInput } from '@vswork/platform/editor/common/editor.js';
import {
    FileChangesEvent,
    FileOperationEvent,
    FileSystemProviderCapabilities,
    IBaseFileStat,
    ICreateFileOptions,
    IFileContent,
    IFileService,
    IFileStat,
    IFileStatResult,
    IFileStatWithMetadata,
    IFileStatWithPartialMetadata,
    IFileStreamContent,
    IFileSystemProvider,
    IFileSystemProviderActivationEvent,
    IFileSystemProviderCapabilitiesChangeEvent,
    IFileSystemWatcher,
    IReadFileOptions,
    IReadFileStreamOptions,
    IResolveFileOptions,
    IResolveMetadataFileOptions,
    IWatchOptions,
    IWatchOptionsWithCorrelation,
    IWriteFileOptions
} from '@vswork/platform/files/common/files.js';
import { AbstractLoggerService, ILogger, LogLevel, NullLogger } from '@vswork/platform/log/common/log.js';
import {
    IMarker,
    IMarkerChangeOptions,
    IMarkerData,
    IMarkerService,
    IResourceMarker,
    MarkerStatistics
} from '@vswork/platform/markers/common/markers.js';
import product from '@vswork/platform/product/common/product.js';
import { IProgress, IProgressStep } from '@vswork/platform/progress/common/progress.js';
import { InMemoryStorageService, WillSaveStateReason } from '@vswork/platform/storage/common/storage.js';
import { TestWorkspace } from '@vswork/platform/tests/workspace/common/testWorkspace.js';
import { toUserDataProfile } from '@vswork/platform/userDataProfile/common/userDataProfile.js';
import {
    getWorkspaceScope,
    ISingleFolderWorkspaceIdentifier,
    IWorkspace,
    IWorkspaceContextService,
    IWorkspaceFolder,
    IWorkspaceFoldersChangeEvent,
    IWorkspaceFoldersWillChangeEvent,
    IWorkspaceIdentifier,
    WorkbenchMode,
    WorkbenchState,
    Workspace
} from '@vswork/platform/workspace/common/workspace.js';
import {
    IWorkspaceTrustAuthorityMapping,
    IWorkspaceTrustEnablementService,
    IWorkspaceTrustManagementService,
    IWorkspaceTrustRequestService,
    IWorkspaceTrustTransitionParticipant,
    IWorkspaceTrustUriInfo,
    ResourceTrustRequestOptions,
    WorkspaceTrustRequestOptions,
    WorkspaceTrustUriResponse
} from '@vswork/platform/workspace/common/workspaceTrust.js';

import { GroupIdentifier, IRevertOptions, ISaveOptions, SaveReason } from '../../../../src/vs/workbench/common/editor.js';
import { EditorInput } from '../../../../src/vs/workbench/common/editor/editorInput.js';
import { IActivity, IActivityService, IViewTitleBadge } from '../../../../src/vs/workbench/services/activity/common/activity.js';
import { NullExtensionService } from '../../../../src/vs/workbench/services/extensions/common/extensions.js';
import {
    IAutoSaveConfiguration,
    IAutoSaveMode,
    IFilesConfigurationService
} from '../../../../src/vs/workbench/services/filesConfiguration/common/filesConfigurationService.js';
import { IHistoryService } from '../../../../src/vs/workbench/services/history/common/history.js';
import {
    BeforeShutdownErrorEvent,
    ILifecycleService,
    InternalBeforeShutdownEvent,
    LifecyclePhase,
    ShutdownReason,
    StartupKind,
    WillShutdownEvent
} from '../../../../src/vs/workbench/services/lifecycle/common/lifecycle.js';
import { IResourceEncoding } from '../../../../src/vs/workbench/services/textfile/common/textfiles.js';
import { IUserDataProfileService } from '../../../../src/vs/workbench/services/userDataProfile/common/userDataProfile.js';
import { IStoredFileWorkingCopySaveEvent } from '../../../../src/vs/workbench/services/workingCopy/common/storedFileWorkingCopy.js';
import {
    IWorkingCopy,
    IWorkingCopyBackup,
    WorkingCopyCapabilities
} from '../../../../src/vs/workbench/services/workingCopy/common/workingCopy.js';
import {
    ICopyOperation,
    ICreateFileOperation,
    ICreateOperation,
    IDeleteOperation,
    IFileOperationUndoRedoInfo,
    IMoveOperation,
    IStoredFileWorkingCopySaveParticipant,
    IStoredFileWorkingCopySaveParticipantContext,
    IWorkingCopyFileOperationParticipant,
    IWorkingCopyFileService,
    WorkingCopyFileEvent
} from '../../../../src/vs/workbench/services/workingCopy/common/workingCopyFileService.js';

export class TestLoggerService extends AbstractLoggerService {
    constructor(logsHome?: URI) {
        super(LogLevel.Info, logsHome ?? URI.file('tests').with({ scheme: 'vscode-tests' }));
    }
    protected doCreateLogger(): ILogger {
        return new NullLogger();
    }
}

export class TestTextResourcePropertiesService implements ITextResourcePropertiesService {
    declare readonly _serviceBrand: undefined;

    constructor(
        @IConfigurationService
        private readonly configurationService: IConfigurationService
    ) {}

    getEOL(resource: URI, language?: string): string {
        const eol = this.configurationService.getValue('files.eol', { overrideIdentifier: language, resource });
        if (eol && typeof eol === 'string' && eol !== 'auto') {
            return eol;
        }
        return isLinux || isMacintosh ? '\n' : '\r\n';
    }
}

export class TestUserDataProfileService implements IUserDataProfileService {
    readonly _serviceBrand: undefined;
    readonly onDidChangeCurrentProfile = Event.None;
    readonly currentProfile = toUserDataProfile(
        'test',
        'test',
        URI.file('tests').with({ scheme: 'vscode-tests' }),
        URI.file('tests').with({ scheme: 'vscode-tests' })
    );
    async updateCurrentProfile(): Promise<void> {}
}

export class TestContextService implements IWorkspaceContextService {
    declare readonly _serviceBrand: undefined;

    private workspace: IWorkspace;
    private options: object;

    private readonly _onDidChangeWorkspaceName: Emitter<void>;
    get onDidChangeWorkspaceName(): Event<void> {
        return this._onDidChangeWorkspaceName.event;
    }

    private readonly _onWillChangeWorkspaceFolders: Emitter<IWorkspaceFoldersWillChangeEvent>;
    get onWillChangeWorkspaceFolders(): Event<IWorkspaceFoldersWillChangeEvent> {
        return this._onWillChangeWorkspaceFolders.event;
    }

    private readonly _onDidChangeWorkspaceFolders: Emitter<IWorkspaceFoldersChangeEvent>;
    get onDidChangeWorkspaceFolders(): Event<IWorkspaceFoldersChangeEvent> {
        return this._onDidChangeWorkspaceFolders.event;
    }

    private readonly _onDidChangeWorkbenchState: Emitter<WorkbenchState>;
    get onDidChangeWorkbenchState(): Event<WorkbenchState> {
        return this._onDidChangeWorkbenchState.event;
    }
    readonly onDidChangeWorkbenchScope: Event<URI | undefined> = Event.None;
    readonly onDidChangeWorkbenchMode: Event<WorkbenchMode> = Event.None;

    constructor(workspace = TestWorkspace, options: object | null = null) {
        this.workspace = workspace;
        this.options = options ?? (Object.create(null) as object);
        this._onDidChangeWorkspaceName = new Emitter<void>();
        this._onWillChangeWorkspaceFolders = new Emitter<IWorkspaceFoldersWillChangeEvent>();
        this._onDidChangeWorkspaceFolders = new Emitter<IWorkspaceFoldersChangeEvent>();
        this._onDidChangeWorkbenchState = new Emitter<WorkbenchState>();
    }

    getFolders(): IWorkspaceFolder[] {
        return this.workspace ? this.workspace.folders : [];
    }

    getWorkbenchScope(): URI | undefined {
        return getWorkspaceScope(this.workspace);
    }

    getWorkbenchMode(): WorkbenchMode {
        return WorkbenchMode.Editor;
    }

    getWorkbenchState(): WorkbenchState {
        if (this.workspace.configuration) {
            return WorkbenchState.WORKSPACE;
        }

        if (this.workspace.folders.length) {
            return WorkbenchState.FOLDER;
        }

        return WorkbenchState.EMPTY;
    }

    hasWorkspaceData(): boolean {
        return this.getWorkbenchState() !== WorkbenchState.EMPTY;
    }

    getCompleteWorkspace(): Promise<IWorkspace> {
        return Promise.resolve(this.getWorkspace());
    }

    getWorkspace(): IWorkspace {
        return this.workspace;
    }

    getWorkspaceFolder(resource: URI): IWorkspaceFolder | null {
        return this.workspace instanceof Workspace
            ? this.workspace.getFolder(resource)
            : (this.workspace.folders.find((folder) => isEqualOrParent(resource, folder.uri)) ?? null);
    }

    setWorkspace(workspace: IWorkspace | Pick<IWorkspace, 'id' | 'folders'>): void {
        this.workspace = 'uri' in workspace ? workspace : { ...workspace, uri: undefined };
    }

    getOptions() {
        return this.options;
    }

    updateOptions() {}

    isInsideWorkspace(resource: URI): boolean {
        if (resource && this.workspace) {
            return isEqualOrParent(resource, this.workspace.folders[0].uri);
        }

        return false;
    }

    toResource(workspaceRelativePath: string): URI {
        return URI.file(join('C:\\', workspaceRelativePath));
    }

    isCurrentWorkspace(workspaceIdOrFolder: IWorkspaceIdentifier | ISingleFolderWorkspaceIdentifier | URI): boolean {
        return URI.isUri(workspaceIdOrFolder) && isEqual(this.workspace.folders[0].uri, workspaceIdOrFolder);
    }
}

export class TestStorageService extends InMemoryStorageService {
    testEmitWillSaveState(reason: WillSaveStateReason): void {
        super.emitWillSaveState(reason);
    }
}

export class TestHistoryService implements IHistoryService {
    declare readonly _serviceBrand: undefined;

    constructor(private root?: URI) {}

    async reopenLastClosedEditor(): Promise<void> {}
    async goForward(): Promise<void> {}
    async goBack(): Promise<void> {}
    async goPrevious(): Promise<void> {}
    async goLast(): Promise<void> {}
    removeFromHistory(_input: EditorInput | IResourceEditorInput): void {}
    clear(): void {}
    clearRecentlyOpened(): void {}
    saveRecentlyOpened(): void {}
    restoreRecentlyOpened(): void {}
    getHistory(): readonly (EditorInput | IResourceEditorInput)[] {
        return [];
    }
    async openNextRecentlyUsedEditor(_group?: GroupIdentifier): Promise<void> {}
    async openPreviouslyUsedEditor(_group?: GroupIdentifier): Promise<void> {}
    getLastActiveWorkspaceRoot(_schemeFilter: string): URI | undefined {
        return this.root;
    }
    getLastActiveFile(_schemeFilter: string): URI | undefined {
        return undefined;
    }
}

export class TestWorkingCopy extends Disposable implements IWorkingCopy {
    private readonly _onDidChangeDirty = this._register(new Emitter<void>());
    readonly onDidChangeDirty = this._onDidChangeDirty.event;

    private readonly _onDidChangeContent = this._register(new Emitter<void>());
    readonly onDidChangeContent = this._onDidChangeContent.event;

    private readonly _onDidSave = this._register(new Emitter<IStoredFileWorkingCopySaveEvent>());
    readonly onDidSave = this._onDidSave.event;

    readonly capabilities = WorkingCopyCapabilities.None;

    readonly name;

    private dirty = false;

    constructor(
        readonly resource: URI,
        isDirty = false,
        readonly typeId = 'testWorkingCopyType'
    ) {
        super();

        this.name = basename(this.resource);
        this.dirty = isDirty;
    }

    setDirty(dirty: boolean): void {
        if (this.dirty !== dirty) {
            this.dirty = dirty;
            this._onDidChangeDirty.fire();
        }
    }

    setContent(_content: string): void {
        this._onDidChangeContent.fire();
    }

    isDirty(): boolean {
        return this.dirty;
    }

    isModified(): boolean {
        return this.isDirty();
    }

    save(options?: ISaveOptions, stat?: IFileStatWithMetadata): Promise<boolean> {
        return asPromise(() => {
            this._onDidSave.fire({
                reason: options?.reason ?? SaveReason.EXPLICIT,
                stat: stat ?? createFileStat(this.resource),
                source: options?.source
            });

            return true;
        });
    }

    revert(_options?: IRevertOptions): Promise<void> {
        return asPromise(() => {
            this.setDirty(false);
        });
    }

    backup(_token: CancellationToken): Promise<IWorkingCopyBackup> {
        return Promise.resolve({});
    }
}

export function createFileStat(
    resource: URI,
    readonly = false,
    isFile?: boolean,
    isDirectory?: boolean,
    isSymbolicLink?: boolean,
    children?: {
        resource: URI;
        isFile?: boolean;
        isDirectory?: boolean;
        isSymbolicLink?: boolean;
        executable?: boolean;
    }[],
    executable?: boolean
): IFileStatWithMetadata {
    return {
        resource,
        etag: Date.now().toString(),
        mtime: Date.now(),
        ctime: Date.now(),
        size: 42,
        isFile: isFile ?? true,
        isDirectory: isDirectory ?? false,
        isSymbolicLink: isSymbolicLink ?? false,
        readonly,
        locked: false,
        executable: executable ?? false,
        name: basename(resource),
        children: children?.map((c) =>
            createFileStat(c.resource, false, c.isFile, c.isDirectory, c.isSymbolicLink, undefined, c.executable)
        )
    };
}

export class TestWorkingCopyFileService implements IWorkingCopyFileService {
    declare readonly _serviceBrand: undefined;

    readonly onWillRunWorkingCopyFileOperation: Event<WorkingCopyFileEvent> = Event.None;
    readonly onDidFailWorkingCopyFileOperation: Event<WorkingCopyFileEvent> = Event.None;
    readonly onDidRunWorkingCopyFileOperation: Event<WorkingCopyFileEvent> = Event.None;

    addFileOperationParticipant(_participant: IWorkingCopyFileOperationParticipant): IDisposable {
        return Disposable.None;
    }

    readonly hasSaveParticipants = false;
    addSaveParticipant(_participant: IStoredFileWorkingCopySaveParticipant): IDisposable {
        return Disposable.None;
    }
    async runSaveParticipants(
        _workingCopy: IWorkingCopy,
        _context: IStoredFileWorkingCopySaveParticipantContext,
        _progress: IProgress<IProgressStep>,
        _token: CancellationToken
    ): Promise<void> {}

    async delete(
        _operations: IDeleteOperation[],
        _token: CancellationToken,
        _undoInfo?: IFileOperationUndoRedoInfo
    ): Promise<void> {}

    registerWorkingCopyProvider(_provider: (resourceOrFolder: URI) => IWorkingCopy[]): IDisposable {
        return Disposable.None;
    }

    getDirty(_resource: URI): IWorkingCopy[] {
        return [];
    }

    create(
        _operations: ICreateFileOperation[],
        _token: CancellationToken,
        _undoInfo?: IFileOperationUndoRedoInfo
    ): Promise<IFileStatWithMetadata[]> {
        throw new Error('Method not implemented.');
    }
    createFolder(
        _operations: ICreateOperation[],
        _token: CancellationToken,
        _undoInfo?: IFileOperationUndoRedoInfo
    ): Promise<IFileStatWithMetadata[]> {
        throw new Error('Method not implemented.');
    }

    move(
        _operations: IMoveOperation[],
        _token: CancellationToken,
        _undoInfo?: IFileOperationUndoRedoInfo
    ): Promise<IFileStatWithMetadata[]> {
        throw new Error('Method not implemented.');
    }

    copy(
        _operations: ICopyOperation[],
        _token: CancellationToken,
        _undoInfo?: IFileOperationUndoRedoInfo
    ): Promise<IFileStatWithMetadata[]> {
        throw new Error('Method not implemented.');
    }
}

export { mock, type Ctor } from '@vswork/core/tests/common/mock.js';

export class TestExtensionService extends NullExtensionService {}

export const TestProductService = { _serviceBrand: undefined, ...product };

export class TestActivityService implements IActivityService {
    _serviceBrand: undefined;
    onDidChangeActivity = Event.None;
    getViewContainerActivities(_viewContainerId: string): IActivity[] {
        return [];
    }
    getActivity(_id: string): IActivity[] {
        return [];
    }
    showViewContainerActivity(_viewContainerId: string, _badge: IActivity): IDisposable {
        return this;
    }
    showViewActivity(_viewId: string, _badge: IActivity): IDisposable {
        return this;
    }
    readonly onDidChangeViewTitleBadge = Event.None;
    showViewTitleBadge(_viewId: string, _badge: IViewTitleBadge): IDisposable {
        return this;
    }
    getViewTitleBadge(_viewId: string): IViewTitleBadge | undefined {
        return undefined;
    }
    showAccountsActivity(_activity: IActivity): IDisposable {
        return this;
    }
    showGlobalActivity(_activity: IActivity): IDisposable {
        return this;
    }

    dispose() {}
}

export const NullFilesConfigurationService = new (class implements IFilesConfigurationService {
    _serviceBrand: undefined;

    readonly onDidChangeAutoSaveConfiguration = Event.None;
    readonly onDidChangeAutoSaveDisabled = Event.None;
    readonly onDidChangeReadonly = Event.None;
    readonly onDidChangeFilesAssociation = Event.None;

    readonly isHotExitEnabled = false;
    readonly hotExitConfiguration = undefined;

    getAutoSaveConfiguration(): IAutoSaveConfiguration {
        throw new Error('Method not implemented.');
    }
    getAutoSaveMode(): IAutoSaveMode {
        throw new Error('Method not implemented.');
    }
    hasShortAutoSaveDelay(): boolean {
        throw new Error('Method not implemented.');
    }
    toggleAutoSave(): Promise<void> {
        throw new Error('Method not implemented.');
    }
    enableAutoSaveAfterShortDelay(_resourceOrEditor: URI | EditorInput): IDisposable {
        throw new Error('Method not implemented.');
    }
    disableAutoSave(_resourceOrEditor: URI | EditorInput): IDisposable {
        throw new Error('Method not implemented.');
    }
    isReadonly(_resource: URI, _stat?: IBaseFileStat): boolean {
        return false;
    }
    async updateReadonly(
        _resource: URI | URI[],
        _readonly: boolean | IMarkdownString | 'toggle' | 'reset'
    ): Promise<void> {}
    preventSaveConflicts(_resource: URI, _language?: string): boolean {
        throw new Error('Method not implemented.');
    }
})();

export class TestWorkspaceTrustEnablementService implements IWorkspaceTrustEnablementService {
    _serviceBrand: undefined;

    constructor(private isEnabled: boolean = true) {}

    isWorkspaceTrustEnabled(): boolean {
        return this.isEnabled;
    }
}

export class TestWorkspaceTrustManagementService extends Disposable implements IWorkspaceTrustManagementService {
    _serviceBrand: undefined;
    private readonly trustedAuthorities = new Set<{ readonly scheme: string; readonly authority: string }>();

    private _onDidChangeTrust = this._register(new Emitter<boolean>());
    onDidChangeTrust = this._onDidChangeTrust.event;

    private _onDidChangeTrustedFolders = this._register(new Emitter<void>());
    onDidChangeTrustedFolders = this._onDidChangeTrustedFolders.event;

    private _onDidInitiateWorkspaceTrustRequestOnStartup = this._register(new Emitter<void>());
    onDidInitiateWorkspaceTrustRequestOnStartup = this._onDidInitiateWorkspaceTrustRequestOnStartup.event;

    constructor(
        private trusted: boolean = true,
        private trustedUris: ResourceSet = new ResourceSet()
    ) {
        super();
    }

    get acceptsOutOfWorkspaceFiles(): boolean {
        throw new Error('Method not implemented.');
    }

    set acceptsOutOfWorkspaceFiles(value: boolean) {
        throw new Error('Method not implemented.');
    }

    addWorkspaceTrustTransitionParticipant(_participant: IWorkspaceTrustTransitionParticipant): IDisposable {
        throw new Error('Method not implemented.');
    }

    getTrustedUris(): URI[] {
        throw new Error('Method not implemented.');
    }

    setParentFolderTrust(_trusted: boolean): Promise<void> {
        throw new Error('Method not implemented.');
    }

    getUriTrustInfo(uri: URI): Promise<IWorkspaceTrustUriInfo> {
        const authorityTrusted = Array.from(this.trustedAuthorities).some(
            (entry) => entry.scheme === uri.scheme && isEqualAuthority(entry.authority, uri.authority)
        );
        return Promise.resolve({ trusted: authorityTrusted || this.trustedUris.has(uri), uri });
    }

    registerTrustedAuthority(scheme: string, authority: string): IDisposable {
        const entry = { scheme, authority };
        this.trustedAuthorities.add(entry);
        return toDisposable(() => this.trustedAuthorities.delete(entry));
    }

    registerTrustAuthorityMapping(_mapping: IWorkspaceTrustAuthorityMapping): IDisposable {
        return Disposable.None;
    }

    setTrustedUris(folders: URI[]): Promise<void> {
        return asPromise(() => {
            this.trustedUris = new ResourceSet(folders);
        });
    }

    setUrisTrust(_uris: URI[], _trusted: boolean): Promise<void> {
        return Promise.reject(new Error('Method not implemented.'));
    }

    canSetParentFolderTrust(): boolean {
        throw new Error('Method not implemented.');
    }

    canSetWorkspaceTrust(): boolean {
        throw new Error('Method not implemented.');
    }

    isWorkspaceTrustSourceResolved(): boolean {
        return true;
    }

    resolveWorkspaceTrust(): Promise<void> {
        return Promise.reject(new Error('Method not implemented.'));
    }

    isWorkspaceTrusted(): boolean {
        return this.trusted;
    }

    isWorkspaceTrustForced(): boolean {
        return false;
    }

    get workspaceTrustInitialized(): Promise<void> {
        return Promise.resolve();
    }

    get workspaceResolved(): Promise<void> {
        return Promise.resolve();
    }

    setWorkspaceTrust(trusted: boolean): Promise<void> {
        return asPromise(() => {
            if (this.trusted !== trusted) {
                this.trusted = trusted;
                this._onDidChangeTrust.fire(this.trusted);
            }
        });
    }
}

export class TestWorkspaceTrustRequestService extends Disposable implements IWorkspaceTrustRequestService {
    declare _serviceBrand: undefined;

    private readonly _onDidInitiateOpenFilesTrustRequest = this._register(new Emitter<void>());
    readonly onDidInitiateOpenFilesTrustRequest = this._onDidInitiateOpenFilesTrustRequest.event;

    private readonly _onDidInitiateResourcesTrustRequest = this._register(new Emitter<ResourceTrustRequestOptions>());
    readonly onDidInitiateResourcesTrustRequest = this._onDidInitiateResourcesTrustRequest.event;

    private readonly _onDidInitiateWorkspaceTrustRequest = this._register(new Emitter<WorkspaceTrustRequestOptions>());
    readonly onDidInitiateWorkspaceTrustRequest = this._onDidInitiateWorkspaceTrustRequest.event;

    private readonly _onDidInitiateWorkspaceTrustRequestOnStartup = this._register(new Emitter<void>());
    readonly onDidInitiateWorkspaceTrustRequestOnStartup = this._onDidInitiateWorkspaceTrustRequestOnStartup.event;

    constructor(private readonly _trusted: boolean) {
        super();
    }

    requestOpenUrisHandler = (_uris: URI[]) => {
        return Promise.resolve(WorkspaceTrustUriResponse.Open);
    };

    requestOpenFilesTrust(uris: URI[]): Promise<WorkspaceTrustUriResponse> {
        return this.requestOpenUrisHandler(uris);
    }

    completeOpenFilesTrustRequest(_result: WorkspaceTrustUriResponse, _saveResponse: boolean): Promise<void> {
        return Promise.reject(new Error('Method not implemented.'));
    }

    completeResourcesTrustRequest(_uri: URI, _result: WorkspaceTrustUriResponse): Promise<void> {
        return Promise.reject(new Error('Method not implemented.'));
    }

    requestResourcesTrust(_options: ResourceTrustRequestOptions): Promise<boolean | undefined> {
        return asPromise(() => {
            return this._trusted;
        });
    }

    cancelWorkspaceTrustRequest(): void {
        throw new Error('Method not implemented.');
    }

    completeWorkspaceTrustRequest(_trusted?: boolean): Promise<void> {
        return Promise.reject(new Error('Method not implemented.'));
    }

    requestWorkspaceTrust(_options?: WorkspaceTrustRequestOptions): Promise<boolean> {
        return asPromise(() => {
            return this._trusted;
        });
    }

    requestWorkspaceTrustOnStartup(): void {
        throw new Error('Method not implemented.');
    }
}

export class TestMarkerService implements IMarkerService {
    _serviceBrand: undefined;

    onMarkerChanged = Event.None;

    getStatistics(): MarkerStatistics {
        throw new Error('Method not implemented.');
    }
    isSourceTruncated(_resource: URI): boolean {
        return false;
    }
    changeOne(_owner: string, _resource: URI, _markers: IMarkerData[], _options?: IMarkerChangeOptions): void {}
    changeAll(_owner: string, _data: IResourceMarker[]): void {}
    remove(_owner: string, _resources: URI[]): void {}
    read(_filter?: {
        owner?: string | undefined;
        resource?: URI | undefined;
        severities?: number | undefined;
        take?: number | undefined;
    }): IMarker[] {
        return [];
    }
    installResourceFilter(_resource: URI, _reason: string): IDisposable {
        return {
            dispose: () => {
                /* TODO: Implement cleanup logic */
            }
        };
    }
}

export class TestFileService implements IFileService {
    declare readonly _serviceBrand: undefined;

    private readonly _onDidFilesChange = new Emitter<FileChangesEvent>();
    get onDidFilesChange(): Event<FileChangesEvent> {
        return this._onDidFilesChange.event;
    }
    fireFileChanges(event: FileChangesEvent): void {
        this._onDidFilesChange.fire(event);
    }

    private readonly _onDidRunOperation = new Emitter<FileOperationEvent>();
    get onDidRunOperation(): Event<FileOperationEvent> {
        return this._onDidRunOperation.event;
    }
    fireAfterOperation(event: FileOperationEvent): void {
        this._onDidRunOperation.fire(event);
    }

    private readonly _onDidChangeFileSystemProviderCapabilities =
        new Emitter<IFileSystemProviderCapabilitiesChangeEvent>();
    get onDidChangeFileSystemProviderCapabilities(): Event<IFileSystemProviderCapabilitiesChangeEvent> {
        return this._onDidChangeFileSystemProviderCapabilities.event;
    }
    fireFileSystemProviderCapabilitiesChangeEvent(event: IFileSystemProviderCapabilitiesChangeEvent): void {
        this._onDidChangeFileSystemProviderCapabilities.fire(event);
    }

    private _onWillActivateFileSystemProvider = new Emitter<IFileSystemProviderActivationEvent>();
    readonly onWillActivateFileSystemProvider = this._onWillActivateFileSystemProvider.event;
    readonly onDidWatchError = Event.None;

    protected content = 'Hello Html';
    protected lastReadFileUri!: URI;

    readonly = false;

    // Tracking functionality for tests
    readonly writeOperations: Array<{ resource: URI; content: string }> = [];
    readonly readOperations: Array<{ resource: URI }> = [];

    setContent(content: string): void {
        this.content = content;
    }
    getContent(): string {
        return this.content;
    }
    getLastReadFileUri(): URI {
        return this.lastReadFileUri;
    }

    // Clear tracking data for tests
    clearTracking(): void {
        this.writeOperations.length = 0;
        this.readOperations.length = 0;
    }

    resolve(resource: URI, _options: IResolveMetadataFileOptions): Promise<IFileStatWithMetadata>;
    resolve(resource: URI, _options?: IResolveFileOptions): Promise<IFileStat>;
    resolve(resource: URI, _options?: IResolveFileOptions): Promise<IFileStat> {
        return asPromise(() => {
            return createFileStat(resource, this.readonly);
        });
    }

    stat(resource: URI): Promise<IFileStatWithPartialMetadata> {
        return this.resolve(resource, { resolveMetadata: true });
    }

    realpath(resource: URI): Promise<URI> {
        return Promise.resolve(resource);
    }

    async resolveAll(toResolve: { resource: URI; options?: IResolveFileOptions }[]): Promise<IFileStatResult[]> {
        const stats = await Promise.all(
            toResolve.map((resourceAndOption) => this.resolve(resourceAndOption.resource, resourceAndOption.options))
        );

        return stats.map((stat) => ({ stat, success: true }));
    }

    readonly notExistsSet = new ResourceMap<boolean>();

    exists(_resource: URI): Promise<boolean> {
        return asPromise(() => {
            return !this.notExistsSet.has(_resource);
        });
    }

    readShouldThrowError: Error | undefined = undefined;

    readFile(resource: URI, _options?: IReadFileOptions): Promise<IFileContent> {
        return asPromise(() => {
            if (this.readShouldThrowError) {
                throw this.readShouldThrowError;
            }

            this.lastReadFileUri = resource;
            this.readOperations.push({ resource });

            return { ...createFileStat(resource, this.readonly), value: VSBuffer.fromString(this.content) };
        });
    }

    readFileStream(resource: URI, _options?: IReadFileStreamOptions): Promise<IFileStreamContent> {
        return asPromise(() => {
            if (this.readShouldThrowError) {
                throw this.readShouldThrowError;
            }

            this.lastReadFileUri = resource;

            return {
                ...createFileStat(resource, this.readonly),
                value: bufferToStream(VSBuffer.fromString(this.content))
            };
        });
    }

    writeShouldThrowError: Error | undefined = undefined;

    async writeFile(
        resource: URI,
        bufferOrReadable: VSBuffer | VSBufferReadable,
        _options?: IWriteFileOptions
    ): Promise<IFileStatWithMetadata> {
        await timeout(0);

        if (this.writeShouldThrowError) {
            throw this.writeShouldThrowError;
        }

        let content: VSBuffer | undefined;
        if (bufferOrReadable instanceof VSBuffer) {
            content = bufferOrReadable;
        } else {
            try {
                content = readableToBuffer(bufferOrReadable);
            } catch {
                // Some preexisting tests are writing with invalid objects
            }
        }

        if (content) {
            this.writeOperations.push({ resource, content: content.toString() });
        }

        return createFileStat(resource, this.readonly);
    }

    move(_source: URI, _target: URI, _overwrite?: boolean): Promise<IFileStatWithMetadata> {
        return Promise.resolve(null!);
    }
    copy(_source: URI, _target: URI, _overwrite?: boolean): Promise<IFileStatWithMetadata> {
        return Promise.resolve(null!);
    }
    async cloneFile(_source: URI, _target: URI): Promise<void> {}
    createFile(
        _resource: URI,
        _content?: VSBuffer | VSBufferReadable,
        _options?: ICreateFileOptions
    ): Promise<IFileStatWithMetadata> {
        return Promise.resolve(null!);
    }
    createFolder(_resource: URI): Promise<IFileStatWithMetadata> {
        return Promise.resolve(null!);
    }

    onDidChangeFileSystemProviderRegistrations = Event.None;

    private providers = new Map<string, IFileSystemProvider>();

    registerProvider(scheme: string, provider: IFileSystemProvider) {
        this.providers.set(scheme, provider);

        return toDisposable(() => this.providers.delete(scheme));
    }

    getProvider(scheme: string) {
        return this.providers.get(scheme);
    }

    activateProvider(_scheme: string): Promise<void> {
        return asPromise(() => {
            this._onWillActivateFileSystemProvider.fire({ scheme: _scheme, join: () => {} });
        });
    }
    canHandleResource(resource: URI): Promise<boolean> {
        return asPromise(() => {
            return this.hasProvider(resource);
        });
    }
    hasProvider(resource: URI): boolean {
        return resource.scheme === Schemas.file || this.providers.has(resource.scheme);
    }
    listCapabilities() {
        return [
            { scheme: Schemas.file, capabilities: FileSystemProviderCapabilities.FileOpenReadWriteClose },
            ...Iterable.map(this.providers, ([scheme, p]) => {
                return { scheme, capabilities: p.capabilities };
            })
        ];
    }
    hasCapability(resource: URI, capability: FileSystemProviderCapabilities): boolean {
        if (capability === FileSystemProviderCapabilities.PathCaseSensitive && isLinux) {
            return true;
        }

        const provider = this.getProvider(resource.scheme);

        return !!(provider && provider.capabilities & capability);
    }

    async del(_resource: URI, _options?: { useTrash?: boolean; recursive?: boolean }): Promise<void> {}

    createWatcher(_resource: URI, _options: IWatchOptions): IFileSystemWatcher {
        return { onDidChange: Event.None, dispose: () => {} };
    }

    readonly watches: URI[] = [];
    watch(_resource: URI, options: IWatchOptionsWithCorrelation): IFileSystemWatcher;
    watch(_resource: URI): IDisposable;
    watch(_resource: URI): IDisposable {
        this.watches.push(_resource);

        return toDisposable(() => this.watches.splice(this.watches.indexOf(_resource), 1));
    }

    getWriteEncoding(_resource: URI): IResourceEncoding {
        return { encoding: 'utf8', hasBOM: false };
    }
    dispose(): void {}

    canCreateFile(_source: URI, _options?: ICreateFileOptions): Promise<Error | true> {
        return Promise.resolve(true);
    }
    canMove(_source: URI, _target: URI, _overwrite?: boolean): Promise<Error | true> {
        return Promise.resolve(true);
    }
    canCopy(_source: URI, _target: URI, _overwrite?: boolean): Promise<Error | true> {
        return Promise.resolve(true);
    }
    canDelete(
        _resource: URI,
        _options?: { useTrash?: boolean | undefined; recursive?: boolean | undefined }
    ): Promise<Error | true> {
        return Promise.resolve(true);
    }
}

/**
 * TestFileService with in-memory file storage.
 * Use this when your test needs to write files and read them back.
 */
export class InMemoryTestFileService extends TestFileService {
    private files = new ResourceMap<VSBuffer>();

    override clearTracking(): void {
        super.clearTracking();
        this.files.clear();
    }

    override readFile(resource: URI, _options?: IReadFileOptions): Promise<IFileContent> {
        return asPromise(() => {
            if (this.readShouldThrowError) {
                throw this.readShouldThrowError;
            }

            this.lastReadFileUri = resource;
            this.readOperations.push({ resource });

            // Check if we have content in our in-memory store
            const content = this.files.get(resource);
            if (content) {
                return { ...createFileStat(resource, this.readonly), value: content };
            }

            return { ...createFileStat(resource, this.readonly), value: VSBuffer.fromString(this.content) };
        });
    }

    override async writeFile(
        resource: URI,
        bufferOrReadable: VSBuffer | VSBufferReadable,
        _options?: IWriteFileOptions
    ): Promise<IFileStatWithMetadata> {
        await timeout(0);

        if (this.writeShouldThrowError) {
            throw this.writeShouldThrowError;
        }

        let content: VSBuffer;
        if (bufferOrReadable instanceof VSBuffer) {
            content = bufferOrReadable;
        } else {
            content = readableToBuffer(bufferOrReadable);
        }

        // Store in memory and track
        this.files.set(resource, content);
        this.writeOperations.push({ resource, content: content.toString() });

        return createFileStat(resource, this.readonly);
    }

    override del(resource: URI, _options?: { useTrash?: boolean; recursive?: boolean }): Promise<void> {
        return asPromise(() => {
            this.files.delete(resource);
            this.notExistsSet.set(resource, true);
        });
    }

    override async exists(resource: URI): Promise<boolean> {
        const inMemory = this.files.has(resource);
        if (inMemory) {
            return true;
        }

        return super.exists(resource);
    }
}

export class TestLifecycleService extends Disposable implements ILifecycleService {
    declare readonly _serviceBrand: undefined;

    usePhases = false;
    _phase!: LifecyclePhase;
    get phase(): LifecyclePhase {
        return this._phase;
    }
    set phase(value: LifecyclePhase) {
        this._phase = value;
        if (value === LifecyclePhase.Starting) {
            void this.whenStarted.complete();
        } else if (value === LifecyclePhase.Ready) {
            void this.whenReady.complete();
        } else if (value === LifecyclePhase.Restored) {
            void this.whenRestored.complete();
        } else if (value === LifecyclePhase.Eventually) {
            void this.whenEventually.complete();
        }
    }

    private readonly whenStarted = new DeferredPromise<void>();
    private readonly whenReady = new DeferredPromise<void>();
    private readonly whenRestored = new DeferredPromise<void>();
    private readonly whenEventually = new DeferredPromise<void>();
    async when(phase: LifecyclePhase): Promise<void> {
        if (!this.usePhases) {
            return;
        }
        if (phase === LifecyclePhase.Starting) {
            await this.whenStarted.p;
        } else if (phase === LifecyclePhase.Ready) {
            await this.whenReady.p;
        } else if (phase === LifecyclePhase.Restored) {
            await this.whenRestored.p;
        } else if (phase === LifecyclePhase.Eventually) {
            await this.whenEventually.p;
        }
    }

    startupKind!: StartupKind;
    willShutdown = false;

    private readonly _onBeforeShutdown = this._register(new Emitter<InternalBeforeShutdownEvent>());
    get onBeforeShutdown(): Event<InternalBeforeShutdownEvent> {
        return this._onBeforeShutdown.event;
    }

    private readonly _onBeforeShutdownError = this._register(new Emitter<BeforeShutdownErrorEvent>());
    get onBeforeShutdownError(): Event<BeforeShutdownErrorEvent> {
        return this._onBeforeShutdownError.event;
    }

    private readonly _onShutdownVeto = this._register(new Emitter<void>());
    get onShutdownVeto(): Event<void> {
        return this._onShutdownVeto.event;
    }

    private readonly _onWillShutdown = this._register(new Emitter<WillShutdownEvent>());
    get onWillShutdown(): Event<WillShutdownEvent> {
        return this._onWillShutdown.event;
    }

    private readonly _onDidShutdown = this._register(new Emitter<void>());
    get onDidShutdown(): Event<void> {
        return this._onDidShutdown.event;
    }

    shutdownJoiners: Promise<void>[] = [];

    fireShutdown(reason = ShutdownReason.QUIT): void {
        this.shutdownJoiners = [];

        this._onWillShutdown.fire({
            join: (p) => {
                this.shutdownJoiners.push(typeof p === 'function' ? p() : p);
            },
            joiners: () => [],
            force: () => {
                /* No-Op in tests */
            },
            token: CancellationToken.None,
            reason
        });
    }

    fireBeforeShutdown(event: InternalBeforeShutdownEvent): void {
        this._onBeforeShutdown.fire(event);
    }

    fireWillShutdown(event: WillShutdownEvent): void {
        this._onWillShutdown.fire(event);
    }

    shutdown(): Promise<void> {
        return asPromise(() => {
            this.fireShutdown();
        });
    }
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IContextMenuDelegate } from '@vswork/core/browser/contextmenu.js';
import { IDimension } from '@vswork/core/browser/dom.js';
import { Direction, IViewSize } from '@vswork/core/browser/ui/grid/grid.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { asPromise, timeout } from '@vswork/core/common/async.js';
import { VSBuffer, VSBufferReadable, VSBufferReadableStream } from '@vswork/core/common/buffer.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { onUnexpectedError, toError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { isValidBasename } from '@vswork/core/common/extpath.js';
import { IMarkdownString } from '@vswork/core/common/htmlContent.js';
import { Disposable, DisposableStore, IDisposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { observableValue } from '@vswork/core/common/observable.js';
import { posix, win32 } from '@vswork/core/common/path.js';
import { IProcessEnvironment, isWindows, OperatingSystem } from '@vswork/core/common/platform.js';
import { env } from '@vswork/core/common/process.js';
import { basename, isEqual } from '@vswork/core/common/resources.js';
import { newWriteableStream, ReadableStreamEvents } from '@vswork/core/common/stream.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { assertReturnsDefined, upcast } from '@vswork/core/common/types.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock, upcastDeepPartial, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import { ICodeEditorService } from '@vswork/editor/browser/services/codeEditorService.js';
import { IEditorOptions as ICodeEditorOptions } from '@vswork/editor/common/config/editorOptions.js';
import { IPosition, Position as EditorPosition } from '@vswork/editor/common/core/position.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { Selection } from '@vswork/editor/common/core/selection.js';
import { IDiffEditor, IEditor } from '@vswork/editor/common/editorCommon.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { ILanguageConfigurationService } from '@vswork/editor/common/languages/languageConfigurationRegistry.js';
import {
    DefaultEndOfLine,
    EndOfLinePreference,
    ITextBufferFactory,
    ITextSnapshot
} from '@vswork/editor/common/model.js';
import { createTextBufferFactoryFromStream } from '@vswork/editor/common/model/textModel.js';
import { IEditorWorkerService } from '@vswork/editor/common/services/editorWorker.js';
import {
    ILanguageFeatureDebounceService,
    LanguageFeatureDebounceService
} from '@vswork/editor/common/services/languageFeatureDebounce.js';
import { ILanguageFeaturesService } from '@vswork/editor/common/services/languageFeatures.js';
import { LanguageFeaturesService } from '@vswork/editor/common/services/languageFeaturesService.js';
import { LanguageService } from '@vswork/editor/common/services/languageService.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ModelService } from '@vswork/editor/common/services/modelService.js';
import { ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import {
    ITextResourceConfigurationService,
    ITextResourcePropertiesService
} from '@vswork/editor/common/services/textResourceConfiguration.js';
import { ITreeSitterLibraryService } from '@vswork/editor/common/services/treeSitter/treeSitterLibraryService.js';
import { TestCodeEditor } from '@vswork/editor/tests/browser/testCodeEditor.js';
import { TestLanguageConfigurationService } from '@vswork/editor/tests/common/modes/testLanguageConfigurationService.js';
import { TestEditorWorkerService } from '@vswork/editor/tests/common/services/testEditorWorkerService.js';
import { TestTreeSitterLibraryService } from '@vswork/editor/tests/common/services/testTreeSitterLibraryService.js';
import { IAccessibilityService } from '@vswork/platform/accessibility/common/accessibility.js';
import { IAccessibilitySignalService } from '@vswork/platform/accessibilitySignal/browser/accessibilitySignalService.js';
import {
    IActionViewItemService,
    NullActionViewItemService
} from '@vswork/platform/actions/browser/actionViewItemService.js';
import {
    IMenu,
    IMenuActionOptions,
    IMenuChangeEvent,
    IMenuService,
    MenuId,
    MenuItemAction,
    SubmenuItemAction
} from '@vswork/platform/actions/common/actions.js';
import { IFolderBackupInfo, IWorkspaceBackupInfo } from '@vswork/platform/backup/common/backup.js';
import {
    ConfigurationTarget,
    IConfigurationService,
    IConfigurationValue
} from '@vswork/platform/configuration/common/configuration.js';
import { ContextKeyValue, IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { ContextMenuService } from '@vswork/platform/contextview/browser/contextMenuService.js';
import {
    IContextMenuMenuDelegate,
    IContextMenuService,
    IContextViewService
} from '@vswork/platform/contextview/browser/contextView.js';
import { ContextViewService } from '@vswork/platform/contextview/browser/contextViewService.js';
import { IDefaultAccountService } from '@vswork/platform/defaultAccount/common/defaultAccount.js';
import { IDiagnosticInfo, IDiagnosticInfoOptions } from '@vswork/platform/diagnostics/common/diagnostics.js';
import {
    ConfirmResult,
    IDialogService,
    IFileDialogService,
    IOpenDialogOptions,
    IPickAndOpenOptions,
    ISaveDialogOptions
} from '@vswork/platform/dialogs/common/dialogs.js';
import {
    IEditorOptions,
    IResourceEditorInput,
    IResourceEditorInputIdentifier,
    ITextEditorOptions,
    ITextResourceEditorInput
} from '@vswork/platform/editor/common/editor.js';
import { IEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import {
    IExtensionManagementParticipant,
    IExtensionsControlManifest,
    IGalleryExtension,
    ILocalExtension,
    InstallExtensionInfo,
    InstallExtensionResult,
    InstallOptions,
    Metadata,
    UninstallExtensionInfo,
    UninstallOptions
} from '@vswork/platform/extensionManagement/common/extensionManagement.js';
import {
    ExtensionType,
    IExtension,
    IExtensionDescription,
    IRelaxedExtensionManifest,
    TargetPlatform
} from '@vswork/platform/extensions/common/extensions.js';
import {
    FileOperationError,
    FileSystemProviderCapabilities,
    FileType,
    IFileChange,
    IFileDeleteOptions,
    IFileOpenOptions,
    IFileOverwriteOptions,
    IFileReadStreamOptions,
    IFilesConfiguration,
    IFileService,
    IFileStatWithMetadata,
    IFileSystemProvider,
    IFileSystemProviderWithFileReadStreamCapability,
    IFileWriteOptions,
    IStat,
    IWatchOptions
} from '@vswork/platform/files/common/files.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '@vswork/platform/files/common/inMemoryFilesystemProvider.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { IInstantiationService, ServiceIdentifier } from '@vswork/platform/instantiation/common/instantiation.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { ILabelService } from '@vswork/platform/label/common/label.js';
import { ILayoutOffsetInfo } from '@vswork/platform/layout/browser/layoutService.js';
import { IListService } from '@vswork/platform/list/browser/listService.js';
import { ILoggerService, ILogService, NullLogService } from '@vswork/platform/log/common/log.js';
import {
    IMarkdownRendererService,
    MarkdownRendererService
} from '@vswork/platform/markdown/browser/markdownRenderer.js';
import { IMarkerService } from '@vswork/platform/markers/common/markers.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import {
    IManagedSettingsService,
    NullManagedSettingsService
} from '@vswork/platform/policy/common/copilotManagedSettings.js';
import product from '@vswork/platform/product/common/product.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import {
    IProgress,
    IProgressCompositeOptions,
    IProgressDialogOptions,
    IProgressIndicator,
    IProgressNotificationOptions,
    IProgressOptions,
    IProgressService,
    IProgressStep,
    IProgressWindowOptions,
    Progress
} from '@vswork/platform/progress/common/progress.js';
import {
    IInputBox,
    IInputOptions,
    IPickOptions,
    IQuickInput,
    IQuickInputButton,
    IQuickInputService,
    IQuickNavigateConfiguration,
    IQuickPick,
    IQuickPickItem,
    IQuickTree,
    IQuickTreeItem,
    IQuickWidget,
    QuickInputAlignment,
    QuickPickInput
} from '@vswork/platform/quickinput/common/quickInput.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { IRemoteAgentEnvironment } from '@vswork/platform/remote/common/remoteAgentEnvironment.js';
import { IRemoteExtensionsScannerService } from '@vswork/platform/remote/common/remoteExtensionsScanner.js';
import {
    IRemoteSocketFactoryService,
    RemoteSocketFactoryService
} from '@vswork/platform/remote/common/remoteSocketFactoryService.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { NullTelemetryService } from '@vswork/platform/telemetry/common/telemetryUtils.js';
import {
    IExtensionTerminalProfile,
    IShellLaunchConfig,
    ITerminalBackend,
    ITerminalLogService,
    ITerminalProfile,
    TerminalIcon,
    TerminalLocation,
    TerminalShellType
} from '@vswork/platform/terminal/common/terminal.js';
import { TerminalLogService } from '@vswork/platform/terminal/common/terminalLogService.js';
import { TestAccessibilityService } from '@vswork/platform/tests/accessibility/common/testAccessibilityService.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestDialogService } from '@vswork/platform/tests/dialogs/common/testDialogService.js';
import { NullHoverService } from '@vswork/platform/tests/hover/browser/nullHoverService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import {
    MockContextKeyService,
    MockKeybindingService
} from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';
import { TestNotificationService } from '@vswork/platform/tests/notification/common/testNotificationService.js';
import { NullOpenerService } from '@vswork/platform/tests/opener/common/nullOpenerService.js';
import { TestThemeService } from '@vswork/platform/tests/theme/common/testThemeService.js';
import { TestWorkspace } from '@vswork/platform/tests/workspace/common/testWorkspace.js';
import { ColorScheme } from '@vswork/platform/theme/common/theme.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import { IUndoRedoService } from '@vswork/platform/undoRedo/common/undoRedo.js';
import { UndoRedoService } from '@vswork/platform/undoRedo/common/undoRedoService.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { UriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentityService.js';
import {
    IUserDataProfile,
    IUserDataProfilesService,
    UserDataProfilesService
} from '@vswork/platform/userDataProfile/common/userDataProfile.js';
import {
    IOpenEmptyWindowOptions,
    IOpenWindowOptions,
    IRectangle,
    IWindowOpenable,
    MenuBarVisibility
} from '@vswork/platform/window/common/window.js';
import { IWorkspaceContextService, IWorkspaceIdentifier } from '@vswork/platform/workspace/common/workspace.js';
import {
    IWorkspaceTrustManagementService,
    IWorkspaceTrustRequestService
} from '@vswork/platform/workspace/common/workspaceTrust.js';
import {
    IEnterWorkspaceResult,
    IRecent,
    IRecentlyOpened,
    IWorkspaceFolderCreationData,
    IWorkspacesService
} from '@vswork/platform/workspaces/common/workspaces.js';

import { EditorPaneDescriptor, IEditorPaneRegistry } from '../../../src/vs/workbench/browser/editor.js';
import {
    Extensions as PaneCompositeExtensions,
    PaneComposite,
    PaneCompositeDescriptor
} from '../../../src/vs/workbench/browser/panecomposite.js';
import { Part } from '../../../src/vs/workbench/browser/part.js';
import {
    DEFAULT_EDITOR_PART_OPTIONS,
    EditorServiceImpl,
    GroupTransferKind,
    IEditorGroupsView,
    IEditorGroupTitleHeight,
    IEditorGroupView
} from '../../../src/vs/workbench/browser/parts/editor/editor.js';
import { EditorPane } from '../../../src/vs/workbench/browser/parts/editor/editorPane.js';
import { MainEditorPart } from '../../../src/vs/workbench/browser/parts/editor/editorPart.js';
import { EditorParts } from '../../../src/vs/workbench/browser/parts/editor/editorParts.js';
import { SideBySideEditor } from '../../../src/vs/workbench/browser/parts/editor/sideBySideEditor.js';
import { TextEditorPaneSelection } from '../../../src/vs/workbench/browser/parts/editor/textEditor.js';
import { TextResourceEditor } from '../../../src/vs/workbench/browser/parts/editor/textResourceEditor.js';
import { IPaneCompositePart } from '../../../src/vs/workbench/browser/parts/paneCompositePart.js';
import {
    EditorExtensions,
    EditorExtensions as Extensions,
    EditorInputCapabilities,
    EditorInputWithOptions,
    EditorPaneSelectionChangeReason,
    EditorsOrder,
    GroupIdentifier,
    IActiveEditorChangeEvent,
    IEditorCloseEvent,
    IEditorFactoryRegistry,
    IEditorIdentifier,
    IEditorOpenContext,
    IEditorPane,
    IEditorPaneSelection,
    IEditorPartOptions,
    IEditorSerializer,
    IEditorWillMoveEvent,
    IEditorWillOpenEvent,
    IFileEditorInput,
    IMoveResult,
    IResourceDiffEditorInput,
    IRevertOptions,
    ISaveOptions,
    ITextDiffEditorPane,
    IToolbarActions,
    IUntitledTextResourceEditorInput,
    IUntypedEditorInput,
    IVisibleEditorPane
} from '../../../src/vs/workbench/common/editor.js';
import { IGroupModelChangeEvent } from '../../../src/vs/workbench/common/editor/editorGroupModel.js';
import { EditorInput } from '../../../src/vs/workbench/common/editor/editorInput.js';
import { SideBySideEditorInput } from '../../../src/vs/workbench/common/editor/sideBySideEditorInput.js';
import { TextResourceEditorInput } from '../../../src/vs/workbench/common/editor/textResourceEditorInput.js';
import { IPaneComposite } from '../../../src/vs/workbench/common/panecomposite.js';
import { IView, IViewDescriptor, ViewContainer, ViewContainerLocation } from '../../../src/vs/workbench/common/views.js';
import { FileEditorInput } from '../../../src/vs/workbench/contrib/files/browser/editors/fileEditorInput.js';
import { TextFileEditor } from '../../../src/vs/workbench/contrib/files/browser/editors/textFileEditor.js';
import { FILE_EDITOR_INPUT_ID } from '../../../src/vs/workbench/contrib/files/common/files.js';
import {
    ICreateTerminalOptions,
    IDeserializedTerminalEditorInput,
    ITerminalConfigurationService,
    ITerminalEditorService,
    ITerminalGroup,
    ITerminalGroupService,
    ITerminalInstance,
    ITerminalInstanceService,
    TerminalEditorLocation
} from '../../../src/vs/workbench/contrib/terminal/browser/terminal.js';
import { TerminalConfigurationService } from '../../../src/vs/workbench/contrib/terminal/browser/terminalConfigurationService.js';
import { TerminalEditorInput } from '../../../src/vs/workbench/contrib/terminal/browser/terminalEditorInput.js';
import { IEnvironmentVariableService } from '../../../src/vs/workbench/contrib/terminal/common/environmentVariable.js';
import { EnvironmentVariableService } from '../../../src/vs/workbench/contrib/terminal/common/environmentVariableService.js';
import {
    IRegisterContributedProfileArgs,
    IShellLaunchConfigResolveOptions,
    type ITerminalConfiguration,
    ITerminalProfileProvider,
    ITerminalProfileResolverService,
    ITerminalProfileService
} from '../../../src/vs/workbench/contrib/terminal/common/terminal.js';
import { DefaultAccountService } from '../../../src/vs/workbench/services/accounts/browser/defaultAccount.js';
import { IActivityService } from '../../../src/vs/workbench/services/activity/common/activity.js';
import {
    IDecoration,
    IDecorationData,
    IDecorationsProvider,
    IDecorationsService,
    IResourceDecorationChangeEvent
} from '../../../src/vs/workbench/services/decorations/common/decorations.js';
import { CodeEditorService } from '../../../src/vs/workbench/services/editor/browser/codeEditorService.js';
import { EditorPaneService } from '../../../src/vs/workbench/services/editor/browser/editorPaneService.js';
import { EditorResolverService } from '../../../src/vs/workbench/services/editor/browser/editorResolverService.js';
import {
    CustomEditorLabelService,
    ICustomEditorLabelService
} from '../../../src/vs/workbench/services/editor/common/customEditorLabelService.js';
import {
    EditorGroupLayout,
    GroupDirection,
    GroupOrientation,
    GroupsArrangement,
    GroupsOrder,
    IAuxiliaryEditorPart,
    ICloseAllEditorsOptions,
    ICloseEditorOptions,
    ICloseEditorsFilter,
    IContentPart,
    IEditorDropTargetDelegate,
    IEditorGroup,
    IEditorGroupActivationEvent,
    IEditorGroupContextKeyProvider,
    IEditorGroupsContainer,
    IEditorGroupsService,
    IEditorPart,
    IEditorReplacement,
    IEditorWorkingSet,
    IEditorWorkingSetOptions,
    IFindGroupScope,
    IMergeGroupOptions,
    IModalEditorPart,
    IResolvedEditorWorkingSet
} from '../../../src/vs/workbench/services/editor/common/editorGroupsService.js';
import { IEditorPaneService } from '../../../src/vs/workbench/services/editor/common/editorPaneService.js';
import { IEditorResolverService } from '../../../src/vs/workbench/services/editor/common/editorResolverService.js';
import {
    IEditorsChangeEvent,
    IEditorService,
    IRevertAllEditorsOptions,
    ISaveEditorsOptions,
    ISaveEditorsResult,
    IVisibleEditorsChangeEvent,
    PreferredGroup
} from '../../../src/vs/workbench/services/editor/common/editorService.js';
import { BrowserWorkbenchEnvironmentService } from '../../../src/vs/workbench/services/environment/browser/environmentService.js';
import { IWorkbenchEnvironmentService } from '../../../src/vs/workbench/services/environment/common/environmentService.js';
import {
    EnablementState,
    IExtensionManagementServer,
    IResourceExtension,
    IWorkbenchExtensionEnablementService,
    IWorkbenchExtensionManagementService
} from '../../../src/vs/workbench/services/extensionManagement/common/extensionManagement.js';
import { IExtensionService } from '../../../src/vs/workbench/services/extensions/common/extensions.js';
import { BrowserElevatedFileService } from '../../../src/vs/workbench/services/files/browser/elevatedFileService.js';
import { IElevatedFileService } from '../../../src/vs/workbench/services/files/common/elevatedFileService.js';
import {
    FilesConfigurationService,
    IFilesConfigurationService
} from '../../../src/vs/workbench/services/filesConfiguration/common/filesConfigurationService.js';
import { IHistoryService } from '../../../src/vs/workbench/services/history/common/history.js';
import { IHostService, IToastOptions, IToastResult } from '../../../src/vs/workbench/services/host/browser/host.js';
import { LabelService } from '../../../src/vs/workbench/services/label/common/labelService.js';
import { ILanguageDetectionService } from '../../../src/vs/workbench/services/languageDetection/common/languageDetectionWorkerService.js';
import {
    IPartsLayoutState,
    IPartVisibilityChangeEvent,
    IWorkbenchLayoutService,
    PanelAlignment,
    Parts,
    Position as PartPosition,
    SINGLE_WINDOW_PARTS
} from '../../../src/vs/workbench/services/layout/browser/layoutService.js';
import {
    ILifecycleService,
    InternalBeforeShutdownEvent,
    IWillShutdownEventJoiner,
    ShutdownReason,
    WillShutdownEvent
} from '../../../src/vs/workbench/services/lifecycle/common/lifecycle.js';
import {
    IPaneCompositePartService,
    IPinnedViewContainerState
} from '../../../src/vs/workbench/services/panecomposite/browser/panecomposite.js';
import { IPathService } from '../../../src/vs/workbench/services/path/common/pathService.js';
import {
    AccountPolicyGateState,
    IAccountPolicyGateService
} from '../../../src/vs/workbench/services/policies/common/accountPolicyService.js';
import { QuickInputService } from '../../../src/vs/workbench/services/quickinput/browser/quickInputService.js';
import {
    IExtensionHostExitInfo,
    IRemoteAgentConnection,
    IRemoteAgentService
} from '../../../src/vs/workbench/services/remote/common/remoteAgentService.js';
import { BrowserTextFileService } from '../../../src/vs/workbench/services/textfile/browser/browserTextFileService.js';
import { EncodingOracle, IEncodingOverride } from '../../../src/vs/workbench/services/textfile/browser/textFileService.js';
import { UTF8_with_bom, UTF16be, UTF16le } from '../../../src/vs/workbench/services/textfile/common/encoding.js';
import { ITextEditorService, TextEditorService } from '../../../src/vs/workbench/services/textfile/common/textEditorService.js';
import { TextFileEditorModel } from '../../../src/vs/workbench/services/textfile/common/textFileEditorModel.js';
import {
    IReadTextFileOptions,
    ITextFileEditorModel,
    ITextFileEditorModelManager,
    ITextFileService,
    ITextFileStreamContent,
    IWriteTextFileOptions
} from '../../../src/vs/workbench/services/textfile/common/textfiles.js';
import { TextModelResolverService } from '../../../src/vs/workbench/services/textmodelResolver/common/textModelResolverService.js';
import { UntitledTextEditorInput } from '../../../src/vs/workbench/services/untitled/common/untitledTextEditorInput.js';
import {
    IUntitledTextEditorModelManager,
    IUntitledTextEditorService,
    UntitledTextEditorService
} from '../../../src/vs/workbench/services/untitled/common/untitledTextEditorService.js';
import { IUserDataProfileService } from '../../../src/vs/workbench/services/userDataProfile/common/userDataProfile.js';
import { UserDataProfileService } from '../../../src/vs/workbench/services/userDataProfile/common/userDataProfileService.js';
import { IViewsService } from '../../../src/vs/workbench/services/views/common/viewsService.js';
import { BrowserWorkingCopyBackupService } from '../../../src/vs/workbench/services/workingCopy/browser/workingCopyBackupService.js';
import {
    IWorkingCopy,
    IWorkingCopyBackupMeta,
    IWorkingCopyIdentifier
} from '../../../src/vs/workbench/services/workingCopy/common/workingCopy.js';
import {
    IResolvedWorkingCopyBackup,
    IWorkingCopyBackupService
} from '../../../src/vs/workbench/services/workingCopy/common/workingCopyBackup.js';
import { InMemoryWorkingCopyBackupService } from '../../../src/vs/workbench/services/workingCopy/common/workingCopyBackupService.js';
import {
    IWorkingCopyEditorService,
    WorkingCopyEditorService
} from '../../../src/vs/workbench/services/workingCopy/common/workingCopyEditorService.js';
import {
    IWorkingCopyFileService,
    WorkingCopyFileService
} from '../../../src/vs/workbench/services/workingCopy/common/workingCopyFileService.js';
import { IWorkingCopyService, WorkingCopyService } from '../../../src/vs/workbench/services/workingCopy/common/workingCopyService.js';
import {
    TestActivityService,
    TestContextService,
    TestExtensionService,
    TestFileService,
    TestHistoryService,
    TestLifecycleService,
    TestLoggerService,
    TestMarkerService,
    TestProductService,
    TestStorageService,
    TestTextResourcePropertiesService,
    TestWorkspaceTrustManagementService,
    TestWorkspaceTrustRequestService
} from '../common/workbenchTestServices.js';

// Backcompat export
export { TestFileService, TestLifecycleService };

export function createFileEditorInput(instantiationService: IInstantiationService, resource: URI): FileEditorInput {
    return instantiationService.createInstance(
        FileEditorInput,
        resource,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined
    );
}

Registry.as<IEditorFactoryRegistry>(EditorExtensions.EditorFactory).registerFileEditorFactory({
    typeId: FILE_EDITOR_INPUT_ID,

    createFileEditor: (
        resource,
        preferredResource,
        preferredName,
        preferredDescription,
        preferredEncoding,
        preferredLanguageId,
        preferredContents,
        instantiationService
    ): IFileEditorInput => {
        return instantiationService.createInstance(
            FileEditorInput,
            resource,
            preferredResource,
            preferredName,
            preferredDescription,
            preferredEncoding,
            preferredLanguageId,
            preferredContents
        );
    },

    isFileEditor: (obj): obj is IFileEditorInput => {
        return obj instanceof FileEditorInput;
    }
});

export class TestTextResourceEditor extends TextResourceEditor {
    protected override createEditorControl(parent: HTMLElement, configuration: ICodeEditorOptions): void {
        this.editorControl = this._register(
            this.instantiationService.createInstance(TestCodeEditor, parent, configuration, {})
        );
    }
}

export class TestTextFileEditor extends TextFileEditor {
    protected override createEditorControl(parent: HTMLElement, configuration: ICodeEditorOptions): void {
        this.editorControl = this._register(
            this.instantiationService.createInstance(TestCodeEditor, parent, configuration, { contributions: [] })
        );
    }

    setSelection(selection: Selection | undefined, reason: EditorPaneSelectionChangeReason): void {
        this._options = selection ? upcast<IEditorOptions, ITextEditorOptions>({ selection }) : undefined;

        this._onDidChangeSelection.fire({ reason });
    }

    override getSelection(): IEditorPaneSelection | undefined {
        const options = this.options;
        if (!options) {
            return undefined;
        }

        const textSelection = (options as ITextEditorOptions).selection;
        if (!textSelection) {
            return undefined;
        }

        return new TextEditorPaneSelection(
            new Selection(
                textSelection.startLineNumber,
                textSelection.startColumn,
                textSelection.endLineNumber ?? textSelection.startLineNumber,
                textSelection.endColumn ?? textSelection.startColumn
            )
        );
    }
}

export interface ITestInstantiationService extends IInstantiationService {
    stub<T>(service: ServiceIdentifier<T>, stub: unknown): T;
}

export class TestWorkingCopyService extends WorkingCopyService {
    testUnregisterWorkingCopy(workingCopy: IWorkingCopy): void {
        return super.unregisterWorkingCopy(workingCopy);
    }
}

export function workbenchInstantiationService(
    overrides?: {
        environmentService?: (instantiationService: IInstantiationService) => IEnvironmentService;
        fileService?: (instantiationService: IInstantiationService) => IFileService;
        workingCopyBackupService?: (instantiationService: IInstantiationService) => IWorkingCopyBackupService;
        configurationService?: (instantiationService: IInstantiationService) => TestConfigurationService;
        textFileService?: (instantiationService: IInstantiationService) => ITextFileService;
        pathService?: (instantiationService: IInstantiationService) => IPathService;
        editorService?: (instantiationService: IInstantiationService) => IEditorService;
        contextKeyService?: (instantiationService: IInstantiationService) => IContextKeyService;
        textEditorService?: (instantiationService: IInstantiationService) => ITextEditorService;
    },
    disposables: Pick<DisposableStore, 'add'> = new DisposableStore()
): TestInstantiationService {
    const instantiationService = disposables.add(
        new TestInstantiationService(
            new ServiceCollection(
                [ILifecycleService, disposables.add(new TestLifecycleService())],
                [IActionViewItemService, new SyncDescriptor(NullActionViewItemService)]
            )
        )
    );

    instantiationService.stub(IProductService, TestProductService);
    instantiationService.stub(IEditorWorkerService, new TestEditorWorkerService());
    instantiationService.stub(IWorkingCopyService, disposables.add(new TestWorkingCopyService()));
    const environmentService = overrides?.environmentService
        ? overrides.environmentService(instantiationService)
        : TestEnvironmentService;
    instantiationService.stub(IEnvironmentService, environmentService);
    instantiationService.stub(IWorkbenchEnvironmentService, environmentService);
    instantiationService.stub(ILogService, new NullLogService());
    const contextKeyService = overrides?.contextKeyService
        ? overrides.contextKeyService(instantiationService)
        : instantiationService.createInstance(MockContextKeyService);
    instantiationService.stub(IContextKeyService, contextKeyService);
    instantiationService.stub(IProgressService, new TestProgressService());
    const workspaceContextService = new TestContextService(TestWorkspace);
    instantiationService.stub(IWorkspaceContextService, workspaceContextService);
    const configService = overrides?.configurationService
        ? overrides.configurationService(instantiationService)
        : new TestConfigurationService({ files: { participants: { timeout: 60000 } } });
    instantiationService.stub(IConfigurationService, configService);
    const textResourceConfigurationService = new TestTextResourceConfigurationService(configService);
    instantiationService.stub(ITextResourceConfigurationService, textResourceConfigurationService);
    instantiationService.stub(
        IUntitledTextEditorService,
        disposables.add(instantiationService.createInstance(UntitledTextEditorService))
    );
    instantiationService.stub(IStorageService, disposables.add(new TestStorageService()));
    instantiationService.stub(IRemoteAgentService, new TestRemoteAgentService());
    instantiationService.stub(ILanguageDetectionService, new TestLanguageDetectionService());
    const pathService = overrides?.pathService ? overrides.pathService(instantiationService) : new TestPathService();
    instantiationService.stub(IPathService, pathService);
    const layoutService = new TestLayoutService();
    instantiationService.stub(IWorkbenchLayoutService, layoutService);
    instantiationService.stub(IDialogService, new TestDialogService());
    const accessibilityService = new TestAccessibilityService();
    instantiationService.stub(IAccessibilityService, accessibilityService);
    instantiationService.stub(IAccessibilitySignalService, {
        playSignal: async () => {},
        isSoundEnabled(_signal: unknown) {
            return false;
        }
    });
    instantiationService.stub(IFileDialogService, instantiationService.createInstance(TestFileDialogService));
    instantiationService.stub(ILanguageService, disposables.add(instantiationService.createInstance(LanguageService)));
    instantiationService.stub(ILanguageFeaturesService, new LanguageFeaturesService());
    instantiationService.stub(
        ILanguageFeatureDebounceService,
        instantiationService.createInstance(LanguageFeatureDebounceService)
    );
    instantiationService.stub(IHistoryService, new TestHistoryService());
    instantiationService.stub(IActivityService, new TestActivityService());
    instantiationService.stub(ITextResourcePropertiesService, new TestTextResourcePropertiesService(configService));
    instantiationService.stub(IUndoRedoService, instantiationService.createInstance(UndoRedoService));
    const themeService = new TestThemeService();
    instantiationService.stub(IThemeService, themeService);
    instantiationService.stub(ILanguageConfigurationService, disposables.add(new TestLanguageConfigurationService()));
    instantiationService.stub(ITreeSitterLibraryService, new TestTreeSitterLibraryService());
    instantiationService.stub(IModelService, disposables.add(instantiationService.createInstance(ModelService)));
    const fileService = overrides?.fileService
        ? overrides.fileService(instantiationService)
        : disposables.add(new TestFileService());
    instantiationService.stub(IFileService, fileService);
    instantiationService.stub(IUriIdentityService, disposables.add(new UriIdentityService(fileService)));
    const markerService = new TestMarkerService();
    instantiationService.stub(IMarkerService, markerService);
    instantiationService.stub(
        IFilesConfigurationService,
        disposables.add(instantiationService.createInstance(TestFilesConfigurationService))
    );
    const userDataProfilesService = instantiationService.stub(
        IUserDataProfilesService,
        disposables.add(instantiationService.createInstance(UserDataProfilesService))
    );
    instantiationService.stub(
        IUserDataProfileService,
        disposables.add(new UserDataProfileService(userDataProfilesService.defaultProfile))
    );
    instantiationService.stub(
        IWorkingCopyBackupService,
        overrides?.workingCopyBackupService
            ? overrides?.workingCopyBackupService(instantiationService)
            : disposables.add(new TestWorkingCopyBackupService())
    );
    instantiationService.stub(ITelemetryService, NullTelemetryService);
    instantiationService.stub(INotificationService, new TestNotificationService());
    instantiationService.stub(
        IUntitledTextEditorService,
        disposables.add(instantiationService.createInstance(UntitledTextEditorService))
    );
    instantiationService.stub(IMenuService, new TestMenuService());
    const keybindingService = new MockKeybindingService();
    instantiationService.stub(IKeybindingService, keybindingService);
    instantiationService.stub(IDecorationsService, new TestDecorationsService());
    instantiationService.stub(IExtensionService, new TestExtensionService());
    instantiationService.stub(
        IWorkingCopyFileService,
        disposables.add(instantiationService.createInstance(WorkingCopyFileService))
    );
    instantiationService.stub(
        ITextFileService,
        overrides?.textFileService
            ? overrides.textFileService(instantiationService)
            : disposables.add(<ITextFileService>instantiationService.createInstance(TestTextFileService))
    );
    instantiationService.stub(IHostService, <IHostService>instantiationService.createInstance(TestHostService));
    instantiationService.stub(
        ITextModelService,
        <ITextModelService>disposables.add(instantiationService.createInstance(TextModelResolverService))
    );
    instantiationService.stub(ILoggerService, disposables.add(new TestLoggerService(TestEnvironmentService.logsHome)));
    const editorGroupService = new TestEditorGroupsService([new TestEditorGroupView(0)]);
    instantiationService.stub(IEditorGroupsService, editorGroupService);
    instantiationService.stub(
        ILabelService,
        <ILabelService>disposables.add(instantiationService.createInstance(LabelService))
    );
    const editorService = overrides?.editorService
        ? overrides.editorService(instantiationService)
        : disposables.add(new TestEditorService(editorGroupService));
    instantiationService.stub(IEditorService, editorService);
    instantiationService.stub(IEditorPaneService, new EditorPaneService());
    instantiationService.stub(
        IWorkingCopyEditorService,
        disposables.add(instantiationService.createInstance(WorkingCopyEditorService))
    );
    instantiationService.stub(
        IEditorResolverService,
        disposables.add(instantiationService.createInstance(EditorResolverService))
    );
    const textEditorService = overrides?.textEditorService
        ? overrides.textEditorService(instantiationService)
        : disposables.add(instantiationService.createInstance(TextEditorService));
    instantiationService.stub(ITextEditorService, textEditorService);
    instantiationService.stub(
        ICodeEditorService,
        disposables.add(new CodeEditorService(editorService, themeService, configService))
    );
    instantiationService.stub(IPaneCompositePartService, disposables.add(new TestPaneCompositeService()));
    instantiationService.stub(IListService, new TestListService());
    instantiationService.stub(
        IContextViewService,
        disposables.add(instantiationService.createInstance(ContextViewService))
    );
    instantiationService.stub(
        IContextMenuService,
        disposables.add(instantiationService.createInstance(ContextMenuService))
    );
    instantiationService.stub(
        IQuickInputService,
        disposables.add(
            new QuickInputService(
                configService,
                instantiationService,
                keybindingService,
                contextKeyService,
                themeService,
                layoutService,
                NullOpenerService
            )
        )
    );
    instantiationService.stub(IWorkspacesService, new TestWorkspacesService());
    instantiationService.stub(
        IWorkspaceTrustManagementService,
        disposables.add(new TestWorkspaceTrustManagementService())
    );
    instantiationService.stub(
        IWorkspaceTrustRequestService,
        disposables.add(new TestWorkspaceTrustRequestService(false))
    );
    instantiationService.stub(ITerminalInstanceService, new TestTerminalInstanceService());
    instantiationService.stub(ITerminalEditorService, new TestTerminalEditorService());
    instantiationService.stub(ITerminalGroupService, new TestTerminalGroupService());
    instantiationService.stub(ITerminalProfileService, new TestTerminalProfileService());
    instantiationService.stub(ITerminalProfileResolverService, new TestTerminalProfileResolverService());
    instantiationService.stub(
        ITerminalConfigurationService,
        disposables.add(instantiationService.createInstance(TestTerminalConfigurationService))
    );
    instantiationService.stub(
        ITerminalLogService,
        disposables.add(instantiationService.createInstance(TerminalLogService))
    );
    instantiationService.stub(
        IEnvironmentVariableService,
        disposables.add(instantiationService.createInstance(EnvironmentVariableService))
    );
    instantiationService.stub(IElevatedFileService, new BrowserElevatedFileService());
    instantiationService.stub(IRemoteSocketFactoryService, new RemoteSocketFactoryService());
    instantiationService.stub(
        ICustomEditorLabelService,
        disposables.add(new CustomEditorLabelService(configService, workspaceContextService))
    );
    instantiationService.stub(IHoverService, NullHoverService);
    instantiationService.stub(IManagedSettingsService, new NullManagedSettingsService());
    instantiationService.stub(IAccountPolicyGateService, {
        _serviceBrand: undefined,
        gateInfo: { state: AccountPolicyGateState.Inactive },
        onDidChangeGateInfo: Event.None,
        whenInitialized: async () => {}
    });
    instantiationService.stub(IMarkdownRendererService, instantiationService.createInstance(MarkdownRendererService));
    instantiationService.stub(IDefaultAccountService, DefaultAccountService);

    return instantiationService;
}

export class TestServiceAccessor {
    constructor(
        @ILifecycleService public lifecycleService: TestLifecycleService,
        @ITextFileService public textFileService: TestTextFileService,
        @ITextEditorService public textEditorService: ITextEditorService,
        @IWorkingCopyFileService
        public workingCopyFileService: IWorkingCopyFileService,
        @IFilesConfigurationService
        public filesConfigurationService: TestFilesConfigurationService,
        @IWorkspaceContextService public contextService: TestContextService,
        @IModelService public modelService: ModelService,
        @IFileService public fileService: TestFileService,
        @IFileDialogService public fileDialogService: TestFileDialogService,
        @IDialogService public dialogService: TestDialogService,
        @IWorkingCopyService public workingCopyService: TestWorkingCopyService,
        @IEditorService public editorService: TestEditorService,
        @IEditorPaneService public editorPaneService: IEditorPaneService,
        @IWorkbenchEnvironmentService
        public environmentService: IWorkbenchEnvironmentService,
        @IPathService public pathService: IPathService,
        @IEditorGroupsService public editorGroupService: IEditorGroupsService,
        @IEditorResolverService
        public editorResolverService: IEditorResolverService,
        @ILanguageService public languageService: ILanguageService,
        @ITextModelService public textModelResolverService: ITextModelService,
        @IUntitledTextEditorService
        public untitledTextEditorService: UntitledTextEditorService,
        @IConfigurationService
        public testConfigurationService: TestConfigurationService,
        @IWorkingCopyBackupService
        public workingCopyBackupService: TestWorkingCopyBackupService,
        @IHostService public hostService: TestHostService,
        @IQuickInputService public quickInputService: IQuickInputService,
        @ILabelService public labelService: ILabelService,
        @ILogService public logService: ILogService,
        @IUriIdentityService public uriIdentityService: IUriIdentityService,
        @IInstantiationService public instantitionService: IInstantiationService,
        @INotificationService public notificationService: INotificationService,
        @IWorkingCopyEditorService
        public workingCopyEditorService: IWorkingCopyEditorService,
        @IInstantiationService public instantiationService: IInstantiationService,
        @IElevatedFileService public elevatedFileService: IElevatedFileService,
        @IWorkspaceTrustRequestService
        public workspaceTrustRequestService: TestWorkspaceTrustRequestService,
        @IDecorationsService public decorationsService: IDecorationsService,
        @IProgressService public progressService: IProgressService
    ) {}
}

export class TestTextFileService extends BrowserTextFileService {
    private readStreamError: FileOperationError | undefined = undefined;
    private writeError: FileOperationError | undefined = undefined;

    constructor(
        @IFileService fileService: IFileService,
        @IUntitledTextEditorService
        untitledTextEditorService: IUntitledTextEditorModelManager,
        @ILifecycleService lifecycleService: ILifecycleService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IModelService modelService: IModelService,
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService,
        @IDialogService dialogService: IDialogService,
        @IFileDialogService fileDialogService: IFileDialogService,
        @ITextResourceConfigurationService
        textResourceConfigurationService: ITextResourceConfigurationService,
        @IFilesConfigurationService
        filesConfigurationService: IFilesConfigurationService,
        @ICodeEditorService codeEditorService: ICodeEditorService,
        @IPathService pathService: IPathService,
        @IWorkingCopyFileService workingCopyFileService: IWorkingCopyFileService,
        @IUriIdentityService uriIdentityService: IUriIdentityService,
        @ILanguageService languageService: ILanguageService,
        @ILogService logService: ILogService,
        @IElevatedFileService elevatedFileService: IElevatedFileService,
        @IDecorationsService decorationsService: IDecorationsService
    ) {
        super(
            fileService,
            untitledTextEditorService,
            lifecycleService,
            instantiationService,
            modelService,
            environmentService,
            dialogService,
            fileDialogService,
            textResourceConfigurationService,
            filesConfigurationService,
            codeEditorService,
            pathService,
            workingCopyFileService,
            uriIdentityService,
            languageService,
            elevatedFileService,
            logService,
            decorationsService
        );
    }

    setReadStreamErrorOnce(error: FileOperationError): void {
        this.readStreamError = error;
    }

    override async readStream(resource: URI, options?: IReadTextFileOptions): Promise<ITextFileStreamContent> {
        if (this.readStreamError) {
            const error = this.readStreamError;
            this.readStreamError = undefined;

            throw error;
        }

        const content = await this.fileService.readFileStream(resource, options);
        return {
            resource: content.resource,
            name: content.name,
            mtime: content.mtime,
            ctime: content.ctime,
            etag: content.etag,
            encoding: 'utf8',
            value: await createTextBufferFactoryFromStream(content.value),
            size: 10,
            readonly: false,
            locked: false,
            executable: false
        };
    }

    setWriteErrorOnce(error: FileOperationError): void {
        this.writeError = error;
    }

    override async write(
        resource: URI,
        value: string | ITextSnapshot,
        options?: IWriteTextFileOptions
    ): Promise<IFileStatWithMetadata> {
        if (this.writeError) {
            const error = this.writeError;
            this.writeError = undefined;

            throw error;
        }

        return super.write(resource, value, options);
    }
}

export class TestBrowserTextFileServiceWithEncodingOverrides extends BrowserTextFileService {
    private _testEncoding: TestEncodingOracle | undefined;
    override get encoding(): TestEncodingOracle {
        if (!this._testEncoding) {
            this._testEncoding = this._register(this.instantiationService.createInstance(TestEncodingOracle));
        }

        return this._testEncoding;
    }
}

export class TestEncodingOracle extends EncodingOracle {
    protected override get encodingOverrides(): IEncodingOverride[] {
        return [
            { extension: 'utf16le', encoding: UTF16le },
            { extension: 'utf16be', encoding: UTF16be },
            { extension: 'utf8bom', encoding: UTF8_with_bom }
        ];
    }

    protected override set encodingOverrides(overrides: IEncodingOverride[]) {}
}

class TestEnvironmentServiceWithArgs extends BrowserWorkbenchEnvironmentService {
    args = [];
}

export const TestEnvironmentService = new TestEnvironmentServiceWithArgs(
    '',
    URI.file('tests').with({ scheme: 'vscode-tests' }),
    {},
    TestProductService
);

export class TestProgressService implements IProgressService {
    declare readonly _serviceBrand: undefined;

    withProgress<T>(
        options:
            | IProgressOptions
            | IProgressDialogOptions
            | IProgressWindowOptions
            | IProgressNotificationOptions
            | IProgressCompositeOptions,
        task: (progress: IProgress<IProgressStep>) => Promise<T>,
        _onDidCancel?: (choice?: number) => void
    ): Promise<T> {
        return task(Progress.None);
    }
}

export class TestDecorationsService implements IDecorationsService {
    declare readonly _serviceBrand: undefined;

    readonly onDidChangeDecorations: Event<IResourceDecorationChangeEvent> = Event.None;

    registerDecorationsProvider(_provider: IDecorationsProvider): IDisposable {
        return Disposable.None;
    }
    getDecoration(_uri: URI, _includeChildren: boolean, _overwrite?: IDecorationData): IDecoration | undefined {
        return undefined;
    }
}

export class TestMenuService implements IMenuService {
    declare readonly _serviceBrand: undefined;

    createMenu(_id: MenuId, _scopedKeybindingService: IContextKeyService): IMenu {
        return { onDidChange: Event.None, dispose: () => undefined, getActions: () => [] };
    }

    getMenuActions(
        _id: MenuId,
        _contextKeyService: IContextKeyService,
        _options?: IMenuActionOptions
    ): [string, Array<MenuItemAction | SubmenuItemAction>][] {
        return [];
    }

    getMenuContexts(_id: MenuId): ReadonlySet<string> {
        return new Set<string>();
    }

    resetHiddenStates(): void {
        // nothing
    }
}

export class TestFileDialogService implements IFileDialogService {
    declare readonly _serviceBrand: undefined;

    private confirmResult!: ConfirmResult;

    constructor(@IPathService private readonly pathService: IPathService) {}
    async defaultFilePath(_schemeFilter?: string): Promise<URI> {
        return this.pathService.userHome();
    }
    async defaultFolderPath(_schemeFilter?: string): Promise<URI> {
        return this.pathService.userHome();
    }
    async defaultWorkspacePath(_schemeFilter?: string): Promise<URI> {
        return this.pathService.userHome();
    }
    async preferredHome(_schemeFilter?: string): Promise<URI> {
        return this.pathService.userHome();
    }
    pickFileFolderAndOpen(_options: IPickAndOpenOptions): Promise<void> {
        return Promise.resolve();
    }
    pickFileAndOpen(_options: IPickAndOpenOptions): Promise<void> {
        return Promise.resolve();
    }
    pickFolderAndOpen(_options: IPickAndOpenOptions): Promise<void> {
        return Promise.resolve();
    }
    pickWorkspaceAndOpen(_options: IPickAndOpenOptions): Promise<void> {
        return Promise.resolve();
    }

    private fileToSave!: URI;
    setPickFileToSave(path: URI): void {
        this.fileToSave = path;
    }
    pickFileToSave(_defaultUri: URI, _availableFileSystems?: string[]): Promise<URI | undefined> {
        return Promise.resolve(this.fileToSave);
    }

    showSaveDialog(_options: ISaveDialogOptions): Promise<URI | undefined> {
        return Promise.resolve(undefined);
    }
    showOpenDialog(_options: IOpenDialogOptions): Promise<URI[] | undefined> {
        return Promise.resolve(undefined);
    }

    setConfirmResult(result: ConfirmResult): void {
        this.confirmResult = result;
    }
    showSaveConfirm(_fileNamesOrResources: (string | URI)[]): Promise<ConfirmResult> {
        return Promise.resolve(this.confirmResult);
    }
}

export class TestLayoutService implements IWorkbenchLayoutService {
    declare readonly _serviceBrand: undefined;

    openedDefaultEditors = false;

    mainContainerDimension: IDimension = { width: 800, height: 600 };
    activeContainerDimension: IDimension = { width: 800, height: 600 };
    mainContainerOffset: ILayoutOffsetInfo = { top: 0, quickPickTop: 0 };
    activeContainerOffset: ILayoutOffsetInfo = { top: 0, quickPickTop: 0 };

    mainContainer: HTMLElement = mainWindow.document.body;
    containers = [mainWindow.document.body];
    activeContainer: HTMLElement = mainWindow.document.body;

    readonly onDidChangeZenMode: Event<boolean> = Event.None;
    readonly onDidChangeMainEditorCenteredLayout: Event<boolean> = Event.None;
    readonly onDidChangeWindowMaximized: Event<{ windowId: number; maximized: boolean }> = Event.None;
    readonly onDidChangePanelPosition: Event<string> = Event.None;
    readonly onDidChangePanelAlignment: Event<PanelAlignment> = Event.None;
    readonly onDidChangePartVisibility: Event<IPartVisibilityChangeEvent> = Event.None;
    onDidLayoutMainContainer: IWorkbenchLayoutService['onDidLayoutMainContainer'] = Event.None;
    onDidLayoutActiveContainer = Event.None;
    onDidLayoutContainer = Event.None;
    onDidChangeNotificationsVisibility = Event.None;
    onDidAddContainer: IWorkbenchLayoutService['onDidAddContainer'] = Event.None;
    onDidChangeActiveContainer = Event.None;
    onDidChangeAuxiliaryBarMaximized = Event.None;
    onDidChangeAuxiliaryBarMaximizeHidden = Event.None;

    layout(): void {}
    isRestored(): boolean {
        return true;
    }
    whenReady: Promise<void> = Promise.resolve(undefined);
    whenRestored: Promise<void> = Promise.resolve(undefined);
    hasFocus(_part: Parts): boolean {
        return false;
    }
    isFloatingPanelsEnabled(): boolean {
        return false;
    }
    isModernUICompact(): boolean {
        return false;
    }
    getPanelSpacing(): number {
        return this.isModernUICompact() ? 0 : 4;
    }
    focusPart(_part: Parts): void {}
    hasMainWindowBorder(): boolean {
        return false;
    }
    getMainWindowBorderRadius(): string | undefined {
        return undefined;
    }
    isVisible(_part: Parts): boolean {
        return true;
    }
    getContainer(): HTMLElement {
        return mainWindow.document.body;
    }
    whenContainerStylesLoaded() {
        return undefined;
    }
    isTitleBarHidden(): boolean {
        return false;
    }
    isStatusBarHidden(): boolean {
        return false;
    }
    isActivityBarHidden(): boolean {
        return false;
    }
    setActivityBarHidden(_hidden: boolean): void {}
    setBannerHidden(_hidden: boolean): void {}
    isSideBarHidden(): boolean {
        return false;
    }
    async setEditorHidden(_hidden: boolean): Promise<void> {}
    async setSideBarHidden(_hidden: boolean): Promise<void> {}
    async setAuxiliaryBarHidden(_hidden: boolean): Promise<void> {}
    setPartHidden(_hidden: boolean, _part: Parts): void {}
    isSecondarySideBarVisible(): boolean {
        return false;
    }
    toggleSecondarySideBar(): void {}
    isPanelHidden(): boolean {
        return false;
    }
    async setPanelHidden(_hidden: boolean): Promise<void> {}
    toggleMaximizedPanel(): void {}
    isPanelMaximized(): boolean {
        return false;
    }
    toggleMaximizedAuxiliaryBar(): void {}
    setAuxiliaryBarMaximized(_maximized: boolean): boolean {
        return false;
    }
    isAuxiliaryBarMaximized(): boolean {
        return false;
    }
    hideAuxiliaryBarMaximize(): IDisposable {
        return Disposable.None;
    }
    isAuxiliaryBarMaximizeHidden(): boolean {
        return false;
    }
    getPartsLayoutState(): IPartsLayoutState | undefined {
        return undefined;
    }
    applyPartsLayoutState(_state: IPartsLayoutState): void {}
    getMenubarVisibility(): MenuBarVisibility {
        throw new Error('not implemented');
    }
    toggleMenuBar(): void {}
    getSideBarPosition() {
        return PartPosition.LEFT;
    }
    getPanelPosition() {
        return 0;
    }
    getPanelAlignment(): PanelAlignment {
        return 'center';
    }
    setPanelPosition(_position: PartPosition): void {}
    setPanelAlignment(_alignment: PanelAlignment): void {}
    addClass(_clazz: string): void {}
    removeClass(_clazz: string): void {}
    getMaximumEditorDimensions(): IDimension {
        throw new Error('not implemented');
    }
    toggleZenMode(): void {}
    isZenModeActive(): boolean {
        return false;
    }
    isMainEditorLayoutCentered(): boolean {
        return false;
    }
    centerMainEditorLayout(_active: boolean): void {}
    resizePart(_part: Parts, _sizeChangeWidth: number, _sizeChangeHeight: number): void {}
    getSize(_part: Parts): IViewSize {
        throw new Error('Method not implemented.');
    }
    setSize(_part: Parts, _size: IViewSize): void {
        throw new Error('Method not implemented.');
    }
    registerPart(_part: Part): IDisposable {
        return Disposable.None;
    }
    isWindowMaximized(_targetWindow: Window) {
        return false;
    }
    updateWindowMaximizedState(_targetWindow: Window, _maximized: boolean): void {}
    getVisibleNeighborPart(_part: Parts, _direction: Direction): Parts | undefined {
        return undefined;
    }
    focus() {}
}

const activeViewlet = new (mock<PaneComposite & PaneCompositeDescriptor>())();

export class TestPaneCompositeService extends Disposable implements IPaneCompositePartService {
    declare readonly _serviceBrand: undefined;

    readonly onDidPaneCompositeOpen: Event<{ composite: IPaneComposite; viewContainerLocation: ViewContainerLocation }>;
    readonly onDidPaneCompositeClose: Event<{
        composite: IPaneComposite;
        viewContainerLocation: ViewContainerLocation;
    }>;
    readonly onDidChangePinnedViewContainers = Event.None;

    private parts = new Map<ViewContainerLocation, IPaneCompositePart>();

    constructor() {
        super();

        this.parts.set(ViewContainerLocation.Panel, new TestPanelPart());
        this.parts.set(ViewContainerLocation.Sidebar, new TestSideBarPart());

        this.onDidPaneCompositeOpen = Event.any(
            ...[ViewContainerLocation.Panel, ViewContainerLocation.Sidebar].map((loc) =>
                Event.map(this.parts.get(loc)!.onDidPaneCompositeOpen, (composite) => {
                    return { composite, viewContainerLocation: loc };
                })
            )
        );
        this.onDidPaneCompositeClose = Event.any(
            ...[ViewContainerLocation.Panel, ViewContainerLocation.Sidebar].map((loc) =>
                Event.map(this.parts.get(loc)!.onDidPaneCompositeClose, (composite) => {
                    return { composite, viewContainerLocation: loc };
                })
            )
        );
    }

    getPartId(viewContainerLocation: ViewContainerLocation): SINGLE_WINDOW_PARTS {
        return this.getPartByLocation(viewContainerLocation).partId;
    }
    getRegistryId(viewContainerLocation: ViewContainerLocation): string {
        return this.getPartByLocation(viewContainerLocation).registryId;
    }
    openPaneComposite(
        id: string | undefined,
        viewContainerLocation: ViewContainerLocation,
        focus?: boolean
    ): Promise<IPaneComposite | undefined> {
        return this.getPartByLocation(viewContainerLocation).openPaneComposite(id, focus);
    }
    getActivePaneComposite(viewContainerLocation: ViewContainerLocation): IPaneComposite | undefined {
        return this.getPartByLocation(viewContainerLocation).getActivePaneComposite();
    }
    getPaneComposite(id: string, viewContainerLocation: ViewContainerLocation): PaneCompositeDescriptor | undefined {
        return this.getPartByLocation(viewContainerLocation).getPaneComposite(id);
    }
    getPaneComposites(viewContainerLocation: ViewContainerLocation): PaneCompositeDescriptor[] {
        return this.getPartByLocation(viewContainerLocation).getPaneComposites();
    }
    getProgressIndicator(id: string, viewContainerLocation: ViewContainerLocation): IProgressIndicator | undefined {
        return this.getPartByLocation(viewContainerLocation).getProgressIndicator(id);
    }
    hideActivePaneComposite(viewContainerLocation: ViewContainerLocation): void {
        this.getPartByLocation(viewContainerLocation).hideActivePaneComposite();
    }
    getLastActivePaneCompositeId(viewContainerLocation: ViewContainerLocation): string {
        return this.getPartByLocation(viewContainerLocation).getLastActivePaneCompositeId();
    }

    getPinnedPaneCompositeIds(_viewContainerLocation: ViewContainerLocation): string[] {
        throw new Error('Method not implemented.');
    }

    getVisiblePaneCompositeIds(_viewContainerLocation: ViewContainerLocation): string[] {
        throw new Error('Method not implemented.');
    }

    getPaneCompositeIds(_viewContainerLocation: ViewContainerLocation): string[] {
        throw new Error('Method not implemented.');
    }

    getPinnedViewContainers(_viewContainerLocation: ViewContainerLocation): IPinnedViewContainerState[] {
        throw new Error('Method not implemented.');
    }

    setWindowPinnedViewContainers(
        _viewContainerLocation: ViewContainerLocation,
        _pinnedViewContainers: readonly IPinnedViewContainerState[] | undefined
    ): void {
        throw new Error('Method not implemented.');
    }

    getPartByLocation(viewContainerLocation: ViewContainerLocation): IPaneCompositePart {
        return assertReturnsDefined(this.parts.get(viewContainerLocation));
    }
}

export class TestSideBarPart implements IPaneCompositePart {
    declare readonly _serviceBrand: undefined;

    onDidViewletRegisterEmitter = new Emitter<PaneCompositeDescriptor>();
    onDidViewletDeregisterEmitter = new Emitter<PaneCompositeDescriptor>();
    onDidViewletOpenEmitter = new Emitter<IPaneComposite>();
    onDidViewletCloseEmitter = new Emitter<IPaneComposite>();

    readonly partId = Parts.SIDEBAR_PART;
    readonly registryId = PaneCompositeExtensions.Viewlets;
    element: HTMLElement = undefined!;
    minimumWidth = 0;
    maximumWidth = 0;
    minimumHeight = 0;
    maximumHeight = 0;
    onDidChange = Event.None;
    onDidPaneCompositeOpen = this.onDidViewletOpenEmitter.event;
    onDidPaneCompositeClose = this.onDidViewletCloseEmitter.event;
    onDidChangePinnedViewContainers = Event.None;

    openPaneComposite(_id: string, _focus?: boolean): Promise<IPaneComposite | undefined> {
        return Promise.resolve(undefined);
    }
    getPaneComposites(): PaneCompositeDescriptor[] {
        return [];
    }
    getAllViewlets(): PaneCompositeDescriptor[] {
        return [];
    }
    getActivePaneComposite(): IPaneComposite {
        return activeViewlet;
    }
    getDefaultViewletId(): string {
        return 'workbench.view.explorer';
    }
    getPaneComposite(_id: string): PaneCompositeDescriptor | undefined {
        return undefined;
    }
    getProgressIndicator(_id: string) {
        return undefined;
    }
    hideActivePaneComposite(): void {}
    getLastActivePaneCompositeId(): string {
        return undefined!;
    }
    dispose() {}
    getPinnedPaneCompositeIds() {
        return [];
    }
    getVisiblePaneCompositeIds() {
        return [];
    }
    getPaneCompositeIds() {
        return [];
    }
    getPinnedViewContainers() {
        return [];
    }
    setWindowPinnedViewContainers(): void {}
    layout(_width: number, _height: number, _top: number, _left: number): void {}
}

export class TestPanelPart implements IPaneCompositePart {
    declare readonly _serviceBrand: undefined;

    element: HTMLElement = undefined!;
    minimumWidth = 0;
    maximumWidth = 0;
    minimumHeight = 0;
    maximumHeight = 0;
    onDidChange = Event.None;
    onDidPaneCompositeOpen = new Emitter<IPaneComposite>().event;
    onDidPaneCompositeClose = new Emitter<IPaneComposite>().event;
    onDidChangePinnedViewContainers = Event.None;
    readonly partId = Parts.AUXILIARYBAR_PART;
    readonly registryId = PaneCompositeExtensions.Auxiliary;

    openPaneComposite(_id?: string, _focus?: boolean): Promise<undefined> {
        return Promise.resolve(undefined);
    }
    getPaneComposite(_id: string): PaneCompositeDescriptor {
        return activeViewlet;
    }
    getPaneComposites() {
        return [];
    }
    getPinnedPaneCompositeIds() {
        return [];
    }
    getVisiblePaneCompositeIds() {
        return [];
    }
    getPaneCompositeIds() {
        return [];
    }
    getPinnedViewContainers() {
        return [];
    }
    setWindowPinnedViewContainers(): void {}
    getActivePaneComposite(): IPaneComposite {
        return activeViewlet;
    }
    setPanelEnablement(_id: string, _enabled: boolean): void {}
    dispose() {}
    getProgressIndicator(_id: string) {
        return null!;
    }
    hideActivePaneComposite(): void {}
    getLastActivePaneCompositeId(): string {
        return undefined!;
    }
    layout(_width: number, _height: number, _top: number, _left: number): void {}
}

export class TestViewsService implements IViewsService {
    declare readonly _serviceBrand: undefined;

    onDidChangeViewContainerVisibility = new Emitter<{
        id: string;
        visible: boolean;
        location: ViewContainerLocation;
    }>().event;
    isViewContainerVisible(_id: string): boolean {
        return true;
    }
    isViewContainerActive(_id: string): boolean {
        return true;
    }
    getVisibleViewContainer(): ViewContainer | null {
        return null;
    }
    openViewContainer(_id: string, _focus?: boolean): Promise<IPaneComposite | null> {
        return Promise.resolve(null);
    }
    closeViewContainer(_id: string): void {}

    onDidChangeViewVisibilityEmitter = new Emitter<{ id: string; visible: boolean }>();
    onDidChangeViewVisibility = this.onDidChangeViewVisibilityEmitter.event;
    onDidChangeFocusedViewEmitter = new Emitter<void>();
    onDidChangeFocusedView = this.onDidChangeFocusedViewEmitter.event;
    isViewVisible(_id: string): boolean {
        return true;
    }
    getActiveViewWithId<T extends IView>(_id: string): T | null {
        return null;
    }
    getViewWithId<T extends IView>(_id: string): T | null {
        return null;
    }
    openView<T extends IView>(_id: string, _focus?: boolean): Promise<T | null> {
        return Promise.resolve(null);
    }
    closeView(_id: string): void {}
    getViewProgressIndicator(_id: string) {
        return null!;
    }
    getActiveViewPaneContainerWithId(_id: string) {
        return null;
    }
    getFocusedViewName(): string {
        return '';
    }
    getFocusedView(): IViewDescriptor | null {
        return null;
    }
}

export class TestEditorGroupsService implements IEditorGroupsService {
    declare readonly _serviceBrand: undefined;

    constructor(public groups: TestEditorGroupView[] = []) {}

    readonly parts: readonly IEditorPart[] = [this];

    supportsSplitting = true;

    windowId = mainWindow.vscodeWindowId;

    readonly onDidCreateAuxiliaryEditorPart: Event<IAuxiliaryEditorPart> = Event.None;
    readonly onDidChangeActiveGroup: Event<IEditorGroup> = Event.None;
    readonly onDidActivateGroup: Event<IEditorGroupActivationEvent> = Event.None;
    readonly onDidAddGroup: Event<IEditorGroup> = Event.None;
    readonly onDidRemoveGroup: Event<IEditorGroup> = Event.None;
    readonly onDidMoveGroup: Event<IEditorGroup> = Event.None;
    readonly onDidChangeGroupIndex: Event<IEditorGroup> = Event.None;
    readonly onDidChangeGroupLabel: Event<IEditorGroup> = Event.None;
    readonly onDidChangeGroupLocked: Event<IEditorGroup> = Event.None;
    readonly onDidChangeGroupMaximized: Event<boolean> = Event.None;
    readonly onDidFocus: Event<void> = Event.None;
    readonly onDidLayout: Event<IDimension> = Event.None;
    onDidChangeEditorPartOptions = Event.None;
    onDidScroll = Event.None;
    onWillDispose = Event.None;

    orientation = GroupOrientation.HORIZONTAL;
    isReady = true;
    whenReady: Promise<void> = Promise.resolve(undefined);
    whenRestored: Promise<void> = Promise.resolve(undefined);
    hasRestorableState = false;

    contentDimension = { width: 800, height: 600 };

    get activeGroup(): IEditorGroup {
        return this.groups[0];
    }
    get sideGroup(): IEditorGroup {
        return this.groups[0];
    }
    get count(): number {
        return this.groups.length;
    }

    getPart(_group: number | IEditorGroup): IEditorPart {
        return this;
    }
    saveWorkingSet(_name: string): IEditorWorkingSet {
        throw new Error('Method not implemented.');
    }
    getWorkingSets(): IEditorWorkingSet[] {
        throw new Error('Method not implemented.');
    }
    applyWorkingSet(_workingSet: IEditorWorkingSet | 'empty', _options?: IEditorWorkingSetOptions): Promise<boolean> {
        throw new Error('Method not implemented.');
    }
    readonly isApplyingWorkingSet = false;
    readonly onDidChangeApplyingWorkingSet = Event.None;
    resolveWorkingSet(_workingSet: IEditorWorkingSet): IResolvedEditorWorkingSet | undefined {
        throw new Error('Method not implemented.');
    }
    deleteWorkingSet(_workingSet: IEditorWorkingSet): Promise<boolean> {
        throw new Error('Method not implemented.');
    }
    getGroups(_order?: GroupsOrder): readonly IEditorGroup[] {
        return this.groups;
    }
    getGroup(identifier: number): IEditorGroup | undefined {
        return this.groups.find((group) => group.id === identifier);
    }
    getLabel(_identifier: number): string {
        return 'Group 1';
    }
    findGroup(_scope: IFindGroupScope, _source?: number | IEditorGroup, _wrap?: boolean): IEditorGroup {
        throw new Error('not implemented');
    }
    activateGroup(_group: number | IEditorGroup): IEditorGroup {
        throw new Error('not implemented');
    }
    restoreGroup(_group: number | IEditorGroup): IEditorGroup {
        throw new Error('not implemented');
    }
    getSize(_group: number | IEditorGroup): { width: number; height: number } {
        return { width: 100, height: 100 };
    }
    setSize(_group: number | IEditorGroup, _size: { width: number; height: number }): void {}
    arrangeGroups(_arrangement: GroupsArrangement): void {}
    toggleMaximizeGroup(): void {}
    hasMaximizedGroup(): boolean {
        throw new Error('not implemented');
    }
    toggleExpandGroup(): void {}
    applyLayout(_layout: EditorGroupLayout): boolean {
        return true;
    }
    getLayout(): EditorGroupLayout {
        throw new Error('not implemented');
    }
    setGroupOrientation(_orientation: GroupOrientation): void {}
    addGroup(_location: number | IEditorGroup, _direction: GroupDirection): IEditorGroup {
        throw new Error('not implemented');
    }
    removeGroup(_group: number | IEditorGroup): void {}
    moveGroup(
        _group: number | IEditorGroup,
        _location: number | IEditorGroup,
        _direction: GroupDirection
    ): IEditorGroup {
        throw new Error('not implemented');
    }
    mergeGroup(_group: number | IEditorGroup, _target: number | IEditorGroup, _options?: IMergeGroupOptions): boolean {
        throw new Error('not implemented');
    }
    mergeAllGroups(_group: number | IEditorGroup, _options?: IMergeGroupOptions): boolean {
        throw new Error('not implemented');
    }
    copyGroup(
        _group: number | IEditorGroup,
        _location: number | IEditorGroup,
        _direction: GroupDirection
    ): IEditorGroup {
        throw new Error('not implemented');
    }
    centerLayout(_active: boolean): void {}
    isLayoutCentered(): boolean {
        return false;
    }
    createEditorDropTarget(_container: HTMLElement, _delegate: IEditorDropTargetDelegate): IDisposable {
        return Disposable.None;
    }
    registerContextKeyProvider<T extends ContextKeyValue>(_provider: IEditorGroupContextKeyProvider<T>): IDisposable {
        throw new Error('not implemented');
    }
    getScopedInstantiationService(_part: IEditorPart): IInstantiationService {
        throw new Error('Method not implemented.');
    }

    partOptions!: IEditorPartOptions;
    enforcePartOptions(_options: IEditorPartOptions): IDisposable {
        return Disposable.None;
    }

    readonly mainPart = this;
    readonly activeModalEditorPart: IModalEditorPart | undefined = undefined;
    registerEditorPart(_part: IEditorPart): IDisposable {
        return Disposable.None;
    }
    createAuxiliaryEditorPart(): Promise<IAuxiliaryEditorPart> {
        throw new Error('Method not implemented.');
    }
    createEditorPart(): IContentPart {
        throw new Error('Method not implemented.');
    }
    createModalEditorPart(): Promise<IModalEditorPart> {
        throw new Error('Method not implemented.');
    }
}

export class TestEditorGroupView implements IEditorGroupView {
    constructor(public id: number) {}

    windowId = mainWindow.vscodeWindowId;
    groupsView: IEditorGroupsView = undefined!;
    activeEditorPane!: IVisibleEditorPane;
    activeEditor!: EditorInput;
    selectedEditors: EditorInput[] = [];
    previewEditor!: EditorInput;
    count!: number;
    stickyCount!: number;
    disposed!: boolean;
    editors: readonly EditorInput[] = [];
    label!: string;
    isLocked!: boolean;
    ariaLabel!: string;
    index!: number;
    whenRestored: Promise<void> = Promise.resolve(undefined);
    element!: HTMLElement;
    minimumWidth!: number;
    maximumWidth!: number;
    minimumHeight!: number;
    maximumHeight!: number;

    titleHeight!: IEditorGroupTitleHeight;

    isEmpty = true;
    isOpeningEditor = false;

    readonly onWillDispose: Event<void> = Event.None;
    readonly onDidModelChange: Event<IGroupModelChangeEvent> = Event.None;
    readonly onDidRelayout: Event<void> = Event.None;
    readonly onWillCloseEditor: Event<IEditorCloseEvent> = Event.None;
    readonly onDidCloseEditor: Event<IEditorCloseEvent> = Event.None;
    readonly onDidOpenEditorFail: Event<EditorInput> = Event.None;
    readonly onDidFocus: Event<void> = Event.None;
    readonly onDidChange: Event<{ width: number; height: number }> = Event.None;
    readonly onWillMoveEditor: Event<IEditorWillMoveEvent> = Event.None;
    readonly onWillOpenEditor: Event<IEditorWillOpenEvent> = Event.None;
    readonly onDidActiveEditorChange: Event<IActiveEditorChangeEvent> = Event.None;

    getEditors(_order?: EditorsOrder): readonly EditorInput[] {
        return [];
    }
    findEditors(_resource: URI): readonly EditorInput[] {
        return [];
    }
    getEditorByIndex(_index: number): EditorInput {
        throw new Error('not implemented');
    }
    getIndexOfEditor(_editor: EditorInput): number {
        return -1;
    }
    isFirst(_editor: EditorInput): boolean {
        return false;
    }
    isLast(_editor: EditorInput): boolean {
        return false;
    }
    openEditor(_editor: EditorInput, _options?: IEditorOptions): Promise<IEditorPane> {
        throw new Error('not implemented');
    }
    openEditors(_editors: EditorInputWithOptions[]): Promise<IEditorPane> {
        throw new Error('not implemented');
    }
    isPinned(_editor: EditorInput): boolean {
        return false;
    }
    isSticky(_editor: EditorInput): boolean {
        return false;
    }
    isTransient(_editor: EditorInput): boolean {
        return false;
    }
    isActive(_editor: EditorInput | IUntypedEditorInput): boolean {
        return false;
    }
    setSelection(_activeSelectedEditor: EditorInput, _inactiveSelectedEditors: EditorInput[]): Promise<void> {
        throw new Error('not implemented');
    }
    isSelected(_editor: EditorInput): boolean {
        return false;
    }
    contains(_candidate: EditorInput | IUntypedEditorInput): boolean {
        return false;
    }
    moveEditor(_editor: EditorInput, _target: IEditorGroup, _options?: IEditorOptions): boolean {
        return true;
    }
    moveEditors(_editors: EditorInputWithOptions[], _target: IEditorGroup): boolean {
        return true;
    }
    copyEditor(_editor: EditorInput, _target: IEditorGroup, _options?: IEditorOptions): void {}
    copyEditors(_editors: EditorInputWithOptions[], _target: IEditorGroup): void {}
    closeEditor(_editor?: EditorInput, _options?: ICloseEditorOptions): Promise<boolean> {
        return Promise.resolve(true);
    }
    closeEditors(_editors: EditorInput[] | ICloseEditorsFilter, _options?: ICloseEditorOptions): Promise<boolean> {
        return Promise.resolve(true);
    }
    closeAllEditors(options: ICloseAllEditorsOptions & { excludeConfirming: true }): boolean;
    closeAllEditors(options?: ICloseAllEditorsOptions): Promise<boolean>;
    closeAllEditors(options?: ICloseAllEditorsOptions): boolean | Promise<boolean> {
        return options?.excludeConfirming ? true : Promise.resolve(true);
    }
    async replaceEditors(_editors: IEditorReplacement[]): Promise<void> {}
    pinEditor(_editor?: EditorInput): void {}
    stickEditor(_editor?: EditorInput): void {}
    unstickEditor(_editor?: EditorInput): void {}
    lock(_locked: boolean): void {}
    focus(): void {}
    get scopedContextKeyService(): IContextKeyService {
        throw new Error('not implemented');
    }
    setActive(_isActive: boolean): void {}
    notifyIndexChanged(_index: number): void {}
    notifyLabelChanged(_label: string): void {}
    dispose(): void {}
    toJSON(): object {
        return {};
    }
    layout(_width: number, _height: number): void {}
    relayout() {}
    createEditorActions(_menuDisposable: IDisposable): {
        actions: IToolbarActions;
        onDidChange: Event<IMenuChangeEvent>;
    } {
        throw new Error('not implemented');
    }
}

export class TestEditorGroupAccessor implements IEditorGroupsView {
    label: string = '';
    windowId = mainWindow.vscodeWindowId;

    groups: IEditorGroupView[] = [];
    activeGroup!: IEditorGroupView;

    partOptions: IEditorPartOptions = { ...DEFAULT_EDITOR_PART_OPTIONS };

    onDidChangeEditorPartOptions = Event.None;
    onDidVisibilityChange = Event.None;

    getGroup(_identifier: number): IEditorGroupView | undefined {
        throw new Error('Method not implemented.');
    }
    getGroups(_order: GroupsOrder): IEditorGroupView[] {
        throw new Error('Method not implemented.');
    }
    activateGroup(_identifier: number | IEditorGroupView): IEditorGroupView {
        throw new Error('Method not implemented.');
    }
    restoreGroup(_identifier: number | IEditorGroupView): IEditorGroupView {
        throw new Error('Method not implemented.');
    }
    addGroup(_location: number | IEditorGroupView, _direction: GroupDirection): IEditorGroupView {
        throw new Error('Method not implemented.');
    }
    getAddGroupLocation(location: IEditorGroupView): IEditorGroupView {
        return location;
    }
    getTransferTarget(
        _kind: GroupTransferKind,
        _source: IEditorGroupView | number,
        location: IEditorGroupView
    ): IEditorGroupView {
        return location;
    }
    mergeGroup(
        _group: number | IEditorGroupView,
        _target: number | IEditorGroupView,
        _options?: IMergeGroupOptions
    ): boolean {
        throw new Error('Method not implemented.');
    }
    moveGroup(
        _group: number | IEditorGroupView,
        _location: number | IEditorGroupView,
        _direction: GroupDirection
    ): IEditorGroupView {
        throw new Error('Method not implemented.');
    }
    copyGroup(
        _group: number | IEditorGroupView,
        _location: number | IEditorGroupView,
        _direction: GroupDirection
    ): IEditorGroupView {
        throw new Error('Method not implemented.');
    }
    removeGroup(_group: number | IEditorGroupView): void {
        throw new Error('Method not implemented.');
    }
    arrangeGroups(_arrangement: GroupsArrangement, _target?: number | IEditorGroupView): void {
        throw new Error('Method not implemented.');
    }
    toggleMaximizeGroup(_group: number | IEditorGroupView): void {
        throw new Error('Method not implemented.');
    }
    toggleExpandGroup(_group: number | IEditorGroupView): void {
        throw new Error('Method not implemented.');
    }
}

export class TestEditorService extends Disposable implements EditorServiceImpl {
    declare readonly _serviceBrand: undefined;

    readonly onDidActiveEditorChange: Event<void> = Event.None;
    readonly onDidVisibleEditorsChange: Event<IVisibleEditorsChangeEvent> = Event.None;
    readonly onDidEditorsChange: Event<IEditorsChangeEvent> = Event.None;
    readonly onWillOpenEditor: Event<IEditorWillOpenEvent> = Event.None;
    readonly onDidCloseEditor: Event<IEditorCloseEvent> = Event.None;
    readonly onDidOpenEditorFail: Event<IEditorIdentifier> = Event.None;
    readonly onDidMostRecentlyActiveEditorsChange: Event<void> = Event.None;

    private _activeTextEditorControl: ICodeEditor | IDiffEditor | undefined;
    public get activeTextEditorControl(): ICodeEditor | IDiffEditor | undefined {
        return this._activeTextEditorControl;
    }
    public set activeTextEditorControl(value: ICodeEditor | IDiffEditor | undefined) {
        this._activeTextEditorControl = value;
    }

    activeEditorPane: IVisibleEditorPane | undefined;
    activeTextEditorLanguageId: string | undefined;

    private _activeEditor: EditorInput | undefined;
    public get activeEditor(): EditorInput | undefined {
        return this._activeEditor;
    }
    public set activeEditor(value: EditorInput | undefined) {
        this._activeEditor = value;
    }

    editors: readonly EditorInput[] = [];
    mostRecentlyActiveEditors: readonly IEditorIdentifier[] = [];
    visibleEditorPanes: readonly IVisibleEditorPane[] = [];
    visibleTextEditorControls = [];
    getVisibleTextEditorControls(_order: EditorsOrder): readonly (IEditor | IDiffEditor)[] {
        return this.visibleTextEditorControls;
    }
    visibleEditors: readonly EditorInput[] = [];
    count = this.editors.length;

    constructor(private editorGroupService?: IEditorGroupsService) {
        super();
    }
    createScoped(_editorGroupsContainer: IEditorGroupsContainer): IEditorService {
        return this;
    }
    getEditors() {
        return [];
    }
    findEditors() {
        return [];
    }
    openEditor(editor: EditorInput, options?: IEditorOptions, group?: PreferredGroup): Promise<IEditorPane | undefined>;
    openEditor(
        editor: IResourceEditorInput | IUntitledTextResourceEditorInput,
        group?: PreferredGroup
    ): Promise<IEditorPane | undefined>;
    openEditor(editor: IResourceDiffEditorInput, group?: PreferredGroup): Promise<ITextDiffEditorPane | undefined>;
    openEditor(
        editor: EditorInput | IUntypedEditorInput,
        _optionsOrGroup?: IEditorOptions | PreferredGroup,
        _group?: PreferredGroup
    ): Promise<IEditorPane | undefined> {
        return asPromise(() => {
            // openEditor takes ownership of the input, register it to the TestEditorService
            // so it's not marked as leaked during tests.
            if ('dispose' in editor) {
                this._register(editor);
            }
            return undefined;
        });
    }
    async closeEditor(_editor: IEditorIdentifier, _options?: ICloseEditorOptions): Promise<void> {}
    async closeEditors(_editors: IEditorIdentifier[], _options?: ICloseEditorOptions): Promise<void> {}
    doResolveEditorOpenRequest(
        editor: EditorInput | IUntypedEditorInput
    ): [IEditorGroup, EditorInput, IEditorOptions | undefined] | undefined {
        if (!this.editorGroupService) {
            return undefined;
        }

        return [this.editorGroupService.activeGroup, editor as EditorInput, undefined];
    }
    openEditors(
        _editors: EditorInputWithOptions[] | IUntypedEditorInput[],
        _group?: PreferredGroup
    ): Promise<IEditorPane[]> {
        throw new Error('not implemented');
    }
    isOpened(_editor: IResourceEditorInputIdentifier): boolean {
        return false;
    }
    isVisible(_editor: EditorInput): boolean {
        return false;
    }
    replaceEditors(..._args: Parameters<IEditorService['replaceEditors']>) {
        return Promise.resolve(undefined);
    }
    save(_editors: IEditorIdentifier[], _options?: ISaveEditorsOptions): Promise<ISaveEditorsResult> {
        throw new Error('Method not implemented.');
    }
    saveAll(_options?: ISaveEditorsOptions): Promise<ISaveEditorsResult> {
        throw new Error('Method not implemented.');
    }
    revert(_editors: IEditorIdentifier[], _options?: IRevertOptions): Promise<boolean> {
        throw new Error('Method not implemented.');
    }
    revertAll(_options?: IRevertAllEditorsOptions): Promise<boolean> {
        throw new Error('Method not implemented.');
    }
}

export class TestWorkingCopyBackupService extends InMemoryWorkingCopyBackupService {
    readonly resolved: Set<IWorkingCopyIdentifier> = new Set();

    constructor() {
        super();
    }

    parseBackupContent(textBufferFactory: ITextBufferFactory): string {
        const textBuffer = textBufferFactory.create(DefaultEndOfLine.LF).textBuffer;
        const lineCount = textBuffer.getLineCount();
        const range = new Range(1, 1, lineCount, textBuffer.getLineLength(lineCount) + 1);

        return textBuffer.getValueInRange(range, EndOfLinePreference.TextDefined);
    }

    override async resolve<T extends IWorkingCopyBackupMeta>(
        identifier: IWorkingCopyIdentifier
    ): Promise<IResolvedWorkingCopyBackup<T> | undefined> {
        this.resolved.add(identifier);

        return super.resolve(identifier);
    }
}

export function toUntypedWorkingCopyId(resource: URI): IWorkingCopyIdentifier {
    return toTypedWorkingCopyId(resource, '');
}

export function toTypedWorkingCopyId(resource: URI, typeId = 'testBackupTypeId'): IWorkingCopyIdentifier {
    return { typeId, resource };
}

export class InMemoryTestWorkingCopyBackupService extends BrowserWorkingCopyBackupService {
    private backupResourceJoiners: (() => void)[];
    private discardBackupJoiners: (() => void)[];

    discardedBackups: IWorkingCopyIdentifier[];

    constructor() {
        const disposables = new DisposableStore();
        const environmentService = TestEnvironmentService;
        const logService = new NullLogService();
        const fileService = disposables.add(new FileService(logService));
        disposables.add(fileService.registerProvider(Schemas.file, disposables.add(new InMemoryFileSystemProvider())));
        disposables.add(
            fileService.registerProvider(Schemas.vscodeUserData, disposables.add(new InMemoryFileSystemProvider()))
        );

        super(new TestContextService(TestWorkspace), environmentService, fileService, logService);

        this.backupResourceJoiners = [];
        this.discardBackupJoiners = [];
        this.discardedBackups = [];

        this._register(disposables);
    }

    testGetFileService(): IFileService {
        return this.fileService;
    }

    joinBackupResource(): Promise<void> {
        return new Promise((resolve) => {
            this.backupResourceJoiners.push(resolve);
        });
    }

    joinDiscardBackup(): Promise<void> {
        return new Promise((resolve) => {
            this.discardBackupJoiners.push(resolve);
        });
    }

    override async backup(
        identifier: IWorkingCopyIdentifier,
        content?: VSBufferReadableStream | VSBufferReadable,
        versionId?: number,
        meta?: IWorkingCopyBackupMeta,
        token?: CancellationToken
    ): Promise<void> {
        await super.backup(identifier, content, versionId, meta, token);

        while (this.backupResourceJoiners.length) {
            this.backupResourceJoiners.pop()!();
        }
    }

    override async discardBackup(identifier: IWorkingCopyIdentifier): Promise<void> {
        await super.discardBackup(identifier);
        this.discardedBackups.push(identifier);

        while (this.discardBackupJoiners.length) {
            this.discardBackupJoiners.pop()!();
        }
    }

    async getBackupContents(identifier: IWorkingCopyIdentifier): Promise<string> {
        const backupResource = this.toBackupResource(identifier);

        const fileContents = await this.fileService.readFile(backupResource);

        return fileContents.value.toString();
    }
}

export class TestBeforeShutdownEvent implements InternalBeforeShutdownEvent {
    value: boolean | Promise<boolean> | undefined;
    finalValue: (() => boolean | Promise<boolean>) | undefined;
    reason = ShutdownReason.CLOSE;

    veto(value: boolean | Promise<boolean>): void {
        this.value = value;
    }

    finalVeto(vetoFn: () => boolean | Promise<boolean>): void {
        this.value = vetoFn();
        this.finalValue = vetoFn;
    }
}

export class TestWillShutdownEvent implements WillShutdownEvent {
    value: Promise<void>[] = [];
    joiners = () => [];
    reason = ShutdownReason.CLOSE;
    token = CancellationToken.None;

    join(promise: Promise<void> | (() => Promise<void>), _joiner: IWillShutdownEventJoiner): void {
        this.value.push(typeof promise === 'function' ? promise() : promise);
    }

    force() {
        /* No-Op in tests */
    }
}

export class TestTextResourceConfigurationService implements ITextResourceConfigurationService {
    declare readonly _serviceBrand: undefined;

    constructor(private configurationService = new TestConfigurationService()) {}

    onDidChangeConfiguration() {
        return { dispose() {} };
    }

    getValue<T>(resource: URI, arg2?: IPosition | string | null, arg3?: string): T {
        const position: IPosition | null = EditorPosition.isIPosition(arg2) ? arg2 : null;
        const section: string | undefined = position
            ? typeof arg3 === 'string'
                ? arg3
                : undefined
            : typeof arg2 === 'string'
              ? arg2
              : undefined;
        return this.configurationService.getValue(section, { resource }) as T;
    }

    inspect<T>(
        resource: URI | undefined,
        position: IPosition | null,
        section: string
    ): IConfigurationValue<Readonly<T>> {
        return this.configurationService.inspect<T>(section, { resource });
    }

    updateValue(resource: URI, key: string, value: unknown, _configurationTarget?: ConfigurationTarget): Promise<void> {
        return this.configurationService.updateValue(key, value);
    }
}

export class RemoteFileSystemProvider implements IFileSystemProvider {
    constructor(
        private readonly wrappedFsp: IFileSystemProvider,
        private readonly remoteAuthority: string
    ) {
        this.capabilities = this.wrappedFsp.capabilities;
        this.onDidChangeCapabilities = this.wrappedFsp.onDidChangeCapabilities;
        this.onDidChangeFile = Event.map(this.wrappedFsp.onDidChangeFile, (changes) =>
            changes.map((c) => {
                return {
                    type: c.type,
                    resource: c.resource.with({ scheme: Schemas.vscodeRemote, authority: this.remoteAuthority })
                };
            })
        );
    }

    readonly capabilities: FileSystemProviderCapabilities;
    readonly onDidChangeCapabilities: Event<void>;

    readonly onDidChangeFile: Event<readonly IFileChange[]>;
    watch(resource: URI, opts: IWatchOptions): IDisposable {
        return this.wrappedFsp.watch(this.toFileResource(resource), opts);
    }

    stat(resource: URI): Promise<IStat> {
        return this.wrappedFsp.stat(this.toFileResource(resource));
    }
    mkdir(resource: URI): Promise<void> {
        return this.wrappedFsp.mkdir(this.toFileResource(resource));
    }
    readdir(resource: URI): Promise<[string, FileType][]> {
        return this.wrappedFsp.readdir(this.toFileResource(resource));
    }
    delete(resource: URI, opts: IFileDeleteOptions): Promise<void> {
        return this.wrappedFsp.delete(this.toFileResource(resource), opts);
    }

    rename(from: URI, to: URI, opts: IFileOverwriteOptions): Promise<void> {
        return this.wrappedFsp.rename(this.toFileResource(from), this.toFileResource(to), opts);
    }
    copy(from: URI, to: URI, opts: IFileOverwriteOptions): Promise<void> {
        return this.wrappedFsp.copy!(this.toFileResource(from), this.toFileResource(to), opts);
    }

    readFile(resource: URI): Promise<Uint8Array> {
        return this.wrappedFsp.readFile!(this.toFileResource(resource));
    }
    writeFile(resource: URI, content: Uint8Array, opts: IFileWriteOptions): Promise<void> {
        return this.wrappedFsp.writeFile!(this.toFileResource(resource), content, opts);
    }

    open(resource: URI, opts: IFileOpenOptions): Promise<number> {
        return this.wrappedFsp.open!(this.toFileResource(resource), opts);
    }
    close(fd: number): Promise<void> {
        return this.wrappedFsp.close!(fd);
    }
    read(fd: number, pos: number, data: Uint8Array, offset: number, length: number): Promise<number> {
        return this.wrappedFsp.read!(fd, pos, data, offset, length);
    }
    write(fd: number, pos: number, data: Uint8Array, offset: number, length: number): Promise<number> {
        return this.wrappedFsp.write!(fd, pos, data, offset, length);
    }

    readFileStream(
        resource: URI,
        opts: IFileReadStreamOptions,
        token: CancellationToken
    ): ReadableStreamEvents<Uint8Array> {
        return this.wrappedFsp.readFileStream!(this.toFileResource(resource), opts, token);
    }

    private toFileResource(resource: URI): URI {
        return resource.with({ scheme: Schemas.file, authority: '' });
    }
}

export class TestInMemoryFileSystemProvider
    extends InMemoryFileSystemProvider
    implements IFileSystemProviderWithFileReadStreamCapability
{
    override get capabilities(): FileSystemProviderCapabilities {
        return (
            FileSystemProviderCapabilities.FileReadWrite |
            FileSystemProviderCapabilities.PathCaseSensitive |
            FileSystemProviderCapabilities.FileReadStream
        );
    }

    override readFileStream(resource: URI): ReadableStreamEvents<Uint8Array> {
        const BUFFER_SIZE = 64 * 1024;
        const stream = newWriteableStream<Uint8Array>(
            (data) => VSBuffer.concat(data.map((data) => VSBuffer.wrap(data))).buffer
        );

        (async () => {
            try {
                const data = await this.readFile(resource);

                let offset = 0;
                while (offset < data.length) {
                    await timeout(0);
                    await stream.write(data.subarray(offset, offset + BUFFER_SIZE));
                    offset += BUFFER_SIZE;
                }

                await timeout(0);
                stream.end();
            } catch (error) {
                stream.error(toError(error));
                stream.end();
            }
        })().catch(onUnexpectedError);

        return stream;
    }
}

export const productService: IProductService = { _serviceBrand: undefined, ...product };

export class TestHostService implements IHostService {
    declare readonly _serviceBrand: undefined;

    private _hasFocus = true;
    get hasFocus() {
        return this._hasFocus;
    }
    hadLastFocus(): Promise<boolean> {
        return asPromise(() => {
            return this._hasFocus;
        });
    }

    private _onDidChangeFocus = new Emitter<boolean>();
    readonly onDidChangeFocus = this._onDidChangeFocus.event;

    private _onDidChangeWindow = new Emitter<number>();
    readonly onDidChangeActiveWindow = this._onDidChangeWindow.event;

    readonly onDidChangeFullScreen: Event<{ windowId: number; fullscreen: boolean }> = Event.None;

    setFocus(focus: boolean) {
        this._hasFocus = focus;
        this._onDidChangeFocus.fire(this._hasFocus);
    }

    setActiveWindow(windowId: number) {
        this._onDidChangeWindow.fire(windowId);
    }

    async restart(): Promise<void> {}
    async reload(): Promise<void> {}
    async close(): Promise<void> {}
    async shutdown(): Promise<void> {}
    async withExpectedShutdown<T>(expectedShutdownTask: () => Promise<T>): Promise<T> {
        return await expectedShutdownTask();
    }

    async focus(): Promise<void> {}
    async moveTop(): Promise<void> {}
    getCursorScreenPoint(): Promise<undefined> {
        return Promise.resolve(undefined);
    }

    getWindows(_options: unknown) {
        return Promise.resolve([]);
    }

    async openWindow(_arg1?: IOpenEmptyWindowOptions | IWindowOpenable[], _arg2?: IOpenWindowOptions): Promise<void> {}

    async toggleFullScreen(): Promise<void> {}

    getScreenshot(_rect?: IRectangle): Promise<VSBuffer | undefined> {
        return Promise.resolve(undefined);
    }

    getNativeWindowHandle(_windowId: number): Promise<VSBuffer | undefined> {
        return Promise.resolve(undefined);
    }

    showToast(_options: IToastOptions, _token: CancellationToken): Promise<IToastResult> {
        return Promise.resolve({ supported: false, clicked: false });
    }

    async setWindowDimmed(_targetWindow: Window, _dimmed: boolean): Promise<void> {}

    readonly colorScheme = ColorScheme.DARK;
    onDidChangeColorScheme = Event.None;
}

export class TestFilesConfigurationService extends FilesConfigurationService {
    testOnFilesConfigurationChange(configuration: { files: { hotExit: string } }): void {
        super.onFilesConfigurationChange(upcastDeepPartial<IFilesConfiguration>(configuration), true);
    }
}

export class TestReadonlyTextFileEditorModel extends TextFileEditorModel {
    override isReadonly(): boolean {
        return true;
    }
}

export class TestEditorInput extends EditorInput {
    constructor(
        public resource: URI,
        private readonly _typeId: string
    ) {
        super();
    }

    override get typeId(): string {
        return this._typeId;
    }

    override get editorId(): string {
        return this._typeId;
    }

    override resolve(): Promise<IDisposable | null> {
        return Promise.resolve(null);
    }
}

export function registerTestEditor(
    id: string,
    inputs: SyncDescriptor<EditorInput>[],
    serializerInputId?: string
): IDisposable {
    const disposables = new DisposableStore();

    class TestEditor extends EditorPane {
        private _scopedContextKeyService: IContextKeyService;

        constructor(group: IEditorGroup) {
            super(id, group, NullTelemetryService, new TestThemeService(), disposables.add(new TestStorageService()));
            this._scopedContextKeyService = new MockContextKeyService();
        }

        override async setInput(
            input: EditorInput,
            options: IEditorOptions | undefined,
            context: IEditorOpenContext,
            token: CancellationToken
        ): Promise<void> {
            Promise.resolve(super.setInput(input, options, context, token)).catch(onUnexpectedError);

            await input.resolve();
        }

        override getId(): string {
            return id;
        }
        layout(): void {}
        protected createEditor(): void {}

        override get scopedContextKeyService() {
            return this._scopedContextKeyService;
        }
    }

    disposables.add(
        Registry.as<IEditorPaneRegistry>(Extensions.EditorPane).registerEditorPane(
            EditorPaneDescriptor.create(TestEditor, id, 'Test Editor Control'),
            inputs
        )
    );

    if (serializerInputId) {
        interface ISerializedTestInput {
            resource: string;
        }

        class EditorsObserverTestEditorInputSerializer implements IEditorSerializer {
            canSerialize(_editorInput: EditorInput): boolean {
                return true;
            }

            serialize(editorInput: EditorInput): string {
                const testEditorInput = <TestFileEditorInput>editorInput;
                const testInput: ISerializedTestInput = { resource: testEditorInput.resource.toString() };

                return JSON.stringify(testInput);
            }

            deserialize(instantiationService: IInstantiationService, serializedEditorInput: string): EditorInput {
                const testInput = JSON.parse(serializedEditorInput) as ISerializedTestInput;

                return new TestFileEditorInput(URI.parse(testInput.resource), serializerInputId!);
            }
        }

        disposables.add(
            Registry.as<IEditorFactoryRegistry>(EditorExtensions.EditorFactory).registerEditorSerializer(
                serializerInputId,
                EditorsObserverTestEditorInputSerializer
            )
        );
    }

    return disposables;
}

export function registerTestFileEditor(): IDisposable {
    const disposables = new DisposableStore();

    disposables.add(
        Registry.as<IEditorPaneRegistry>(Extensions.EditorPane).registerEditorPane(
            EditorPaneDescriptor.create(TestTextFileEditor, TestTextFileEditor.ID, 'Text File Editor'),
            [new SyncDescriptor(FileEditorInput)]
        )
    );

    return disposables;
}

export function registerTestResourceEditor(): IDisposable {
    const disposables = new DisposableStore();

    disposables.add(
        Registry.as<IEditorPaneRegistry>(Extensions.EditorPane).registerEditorPane(
            EditorPaneDescriptor.create(TestTextResourceEditor, TestTextResourceEditor.ID, 'Text Editor'),
            [new SyncDescriptor(UntitledTextEditorInput), new SyncDescriptor(TextResourceEditorInput)]
        )
    );

    return disposables;
}

export function registerTestSideBySideEditor(): IDisposable {
    const disposables = new DisposableStore();

    disposables.add(
        Registry.as<IEditorPaneRegistry>(Extensions.EditorPane).registerEditorPane(
            EditorPaneDescriptor.create(SideBySideEditor, SideBySideEditor.ID, 'Text Editor'),
            [new SyncDescriptor(SideBySideEditorInput)]
        )
    );

    return disposables;
}

export class TestFileEditorInput extends EditorInput implements IFileEditorInput {
    readonly preferredResource;

    gotDisposed = false;
    gotSaved = false;
    gotSavedAs = false;
    gotReverted = false;
    dirty = false;
    modified: boolean | undefined;
    private fails = false;

    disableToUntyped = false;

    constructor(
        public resource: URI,
        private _typeId: string
    ) {
        super();

        this.preferredResource = this.resource;
    }

    override get typeId() {
        return this._typeId;
    }
    override get editorId() {
        return this._typeId;
    }

    private _capabilities: EditorInputCapabilities = EditorInputCapabilities.None;
    override get capabilities(): EditorInputCapabilities {
        return this._capabilities;
    }
    override set capabilities(capabilities: EditorInputCapabilities) {
        if (this._capabilities !== capabilities) {
            this._capabilities = capabilities;
            this._onDidChangeCapabilities.fire();
        }
    }

    override resolve(): Promise<IDisposable | null> {
        return !this.fails ? Promise.resolve(null) : Promise.reject(new Error('fails'));
    }
    override matches(
        other: EditorInput | IResourceEditorInput | ITextResourceEditorInput | IUntitledTextResourceEditorInput
    ): boolean {
        if (super.matches(other)) {
            return true;
        }
        if (other instanceof EditorInput) {
            return !!(
                other?.resource &&
                this.resource.toString() === other.resource.toString() &&
                other instanceof TestFileEditorInput &&
                other.typeId === this.typeId
            );
        }
        return (
            isEqual(this.resource, other.resource) &&
            (this.editorId === other.options?.override || other.options?.override === undefined)
        );
    }
    setPreferredResource(_resource: URI): void {}
    async setEncoding(_encoding: string) {}
    getEncoding() {
        return undefined;
    }
    setPreferredName(_name: string): void {}
    setPreferredDescription(_description: string): void {}
    setPreferredEncoding(_encoding: string) {}
    setPreferredContents(_contents: string): void {}
    setLanguageId(_languageId: string, _source?: string) {}
    setPreferredLanguageId(_languageId: string) {}
    setForceOpenAsBinary(): void {}
    setFailToOpen(): void {
        this.fails = true;
    }
    override save(_groupId: GroupIdentifier, _options?: ISaveOptions): Promise<EditorInput | undefined> {
        return asPromise(() => {
            this.gotSaved = true;
            this.dirty = false;
            return this;
        });
    }
    override saveAs(_groupId: GroupIdentifier, _options?: ISaveOptions): Promise<EditorInput | undefined> {
        return asPromise(() => {
            this.gotSavedAs = true;
            return this;
        });
    }
    override revert(_group: GroupIdentifier, _options?: IRevertOptions): Promise<void> {
        return asPromise(() => {
            this.gotReverted = true;
            this.gotSaved = false;
            this.gotSavedAs = false;
            this.dirty = false;
        });
    }
    override toUntyped(): IUntypedEditorInput | undefined {
        if (this.disableToUntyped) {
            return undefined;
        }
        return { resource: this.resource };
    }
    setModified(): void {
        this.modified = true;
    }
    override isModified(): boolean {
        return this.modified === undefined ? this.dirty : this.modified;
    }
    setDirty(): void {
        this.dirty = true;
    }
    override isDirty(): boolean {
        return this.dirty;
    }
    isResolved(): boolean {
        return false;
    }
    override dispose(): void {
        super.dispose();
        this.gotDisposed = true;
    }
    movedEditor: IMoveResult | undefined = undefined;
    override rename(): Promise<IMoveResult | undefined> {
        return asPromise(() => {
            return this.movedEditor;
        });
    }

    private moveDisabledReason: string | undefined = undefined;
    setMoveDisabled(reason: string): void {
        this.moveDisabledReason = reason;
    }

    override canMove(sourceGroup: GroupIdentifier, targetGroup: GroupIdentifier): string | true {
        if (typeof this.moveDisabledReason === 'string') {
            return this.moveDisabledReason;
        }
        return super.canMove(sourceGroup, targetGroup);
    }

    override canMoveToNewWindow(sourceGroup: GroupIdentifier): string | true {
        if (typeof this.moveDisabledReason === 'string') {
            return this.moveDisabledReason;
        }
        return super.canMoveToNewWindow(sourceGroup);
    }
}

export class TestForceRevealFileEditorInput extends TestFileEditorInput {
    override get capabilities(): EditorInputCapabilities {
        return EditorInputCapabilities.ForceReveal;
    }
}

export class TestEditorPart extends MainEditorPart implements IEditorGroupsService {
    declare readonly _serviceBrand: undefined;

    floatingBorderWidth: number | undefined;

    readonly mainPart = this;
    readonly parts: readonly IEditorPart[] = [this];
    readonly activeModalEditorPart: IModalEditorPart | undefined = undefined;

    readonly onDidCreateAuxiliaryEditorPart: Event<IAuxiliaryEditorPart> = Event.None;

    testSaveState(): void {
        return super.saveState();
    }

    protected override getFloatingBorderWidth(): number {
        return this.floatingBorderWidth ?? super.getFloatingBorderWidth();
    }

    clearState(): void {
        const workspaceMemento = this.getMemento(StorageScope.WORKSPACE, StorageTarget.MACHINE) as Record<
            string,
            unknown
        >;
        for (const key of Object.keys(workspaceMemento)) {
            delete workspaceMemento[key];
        }

        const profileMemento = this.getMemento(StorageScope.PROFILE, StorageTarget.MACHINE) as Record<string, unknown>;
        for (const key of Object.keys(profileMemento)) {
            delete profileMemento[key];
        }
    }

    registerEditorPart(_part: IEditorPart): IDisposable {
        return Disposable.None;
    }

    createAuxiliaryEditorPart(): Promise<IAuxiliaryEditorPart> {
        throw new Error('Method not implemented.');
    }

    createEditorPart(): IContentPart {
        throw new Error('Method not implemented.');
    }

    createModalEditorPart(): Promise<IModalEditorPart> {
        throw new Error('Method not implemented.');
    }

    getScopedInstantiationService(_part: IEditorPart): IInstantiationService {
        throw new Error('Method not implemented.');
    }

    getPart(_group: number | IEditorGroup): IEditorPart {
        return this;
    }

    saveWorkingSet(_name: string): IEditorWorkingSet {
        throw new Error('Method not implemented.');
    }
    getWorkingSets(): IEditorWorkingSet[] {
        throw new Error('Method not implemented.');
    }
    applyWorkingSet(_workingSet: IEditorWorkingSet | 'empty', _options?: IEditorWorkingSetOptions): Promise<boolean> {
        throw new Error('Method not implemented.');
    }
    readonly isApplyingWorkingSet = false;
    readonly onDidChangeApplyingWorkingSet = Event.None;
    resolveWorkingSet(_workingSet: IEditorWorkingSet): IResolvedEditorWorkingSet | undefined {
        throw new Error('Method not implemented.');
    }
    deleteWorkingSet(_workingSet: IEditorWorkingSet): Promise<boolean> {
        throw new Error('Method not implemented.');
    }

    registerContextKeyProvider<T extends ContextKeyValue>(_provider: IEditorGroupContextKeyProvider<T>): IDisposable {
        throw new Error('Method not implemented.');
    }
}

export class TestEditorParts extends EditorParts {
    testMainPart!: TestEditorPart;

    protected override createMainEditorPart(): MainEditorPart {
        this.testMainPart = this.instantiationService.createInstance(TestEditorPart, this);

        return this.testMainPart;
    }
}

export async function createEditorParts(
    instantiationService: IInstantiationService,
    disposables: DisposableStore
): Promise<TestEditorParts> {
    const parts = instantiationService.createInstance(TestEditorParts);
    const part = disposables.add(parts).testMainPart;
    part.create(document.createElement('div'));
    part.layout(1080, 800, 0, 0);

    await parts.whenReady;

    return parts;
}

export async function createEditorPart(
    instantiationService: IInstantiationService,
    disposables: DisposableStore
): Promise<TestEditorPart> {
    return (await createEditorParts(instantiationService, disposables)).testMainPart;
}

export class TestListService implements IListService {
    declare readonly _serviceBrand: undefined;

    lastFocusedList: IListService['lastFocusedList'] = undefined;

    register(): IDisposable {
        return Disposable.None;
    }
}

export class TestPathService implements IPathService {
    declare readonly _serviceBrand: undefined;

    constructor(
        private readonly fallbackUserHome: URI = URI.from({ scheme: Schemas.file, path: '/' }),
        public defaultUriScheme = Schemas.file
    ) {}

    hasValidBasename(resource: URI, basename?: string): Promise<boolean>;
    hasValidBasename(resource: URI, os: OperatingSystem, basename?: string): boolean;
    hasValidBasename(resource: URI, arg2?: string | OperatingSystem, name?: string): boolean | Promise<boolean> {
        if (typeof arg2 === 'string' || typeof arg2 === 'undefined') {
            return isValidBasename(arg2 ?? basename(resource));
        }

        return isValidBasename(name ?? basename(resource));
    }

    get path() {
        return Promise.resolve(isWindows ? win32 : posix);
    }

    getOperatingSystem(_resource: URI): Promise<OperatingSystem | undefined> {
        return asPromise(() => {
            return isWindows ? OperatingSystem.Windows : OperatingSystem.Linux;
        });
    }

    async getPath(_resource: URI) {
        return this.path;
    }

    registerPathProvider(): IDisposable {
        return Disposable.None;
    }

    userHome(options?: { preferLocal: boolean }): Promise<URI>;
    userHome(options: { preferLocal: true }): URI;
    userHome(options?: { preferLocal: boolean }): Promise<URI> | URI {
        return options?.preferLocal ? this.fallbackUserHome : Promise.resolve(this.fallbackUserHome);
    }

    get resolvedUserHome() {
        return this.fallbackUserHome;
    }

    fileURI(path: string): Promise<URI> {
        return asPromise(() => {
            return URI.file(path);
        });
    }
}

export interface ITestTextFileEditorModelManager extends ITextFileEditorModelManager, IDisposable {
    add(resource: URI, model: TextFileEditorModel): void;
    remove(resource: URI): void;
}

interface ITestTextFileEditorModel extends ITextFileEditorModel {
    readonly lastResolvedFileStat: IFileStatWithMetadata | undefined;
}

export function getLastResolvedFileStat(model: unknown): IFileStatWithMetadata | undefined {
    const candidate = model as ITestTextFileEditorModel | undefined;

    return candidate?.lastResolvedFileStat;
}

export class TestWorkspacesService implements IWorkspacesService {
    _serviceBrand: undefined;

    onDidChangeRecentlyOpened: IWorkspacesService['onDidChangeRecentlyOpened'] = Event.None;

    createUntitledWorkspace(
        _folders?: IWorkspaceFolderCreationData[],
        _remoteAuthority?: string
    ): Promise<IWorkspaceIdentifier> {
        return Promise.reject(new Error('Method not implemented.'));
    }
    async deleteUntitledWorkspace(_workspace: IWorkspaceIdentifier): Promise<void> {}
    async addRecentlyOpened(_recents: IRecent[]): Promise<void> {}
    async removeRecentlyOpened(_workspaces: URI[]): Promise<void> {}
    async clearRecentlyOpened(): Promise<void> {}
    getRecentlyOpened(): Promise<IRecentlyOpened> {
        return Promise.resolve({ files: [], workspaces: [] });
    }
    getDirtyWorkspaces(): Promise<(IFolderBackupInfo | IWorkspaceBackupInfo)[]> {
        return Promise.resolve([]);
    }
    enterWorkspace(_path: URI): Promise<IEnterWorkspaceResult | undefined> {
        return Promise.reject(new Error('Method not implemented.'));
    }
    getWorkspaceIdentifier(_workspacePath: URI): Promise<IWorkspaceIdentifier> {
        return Promise.reject(new Error('Method not implemented.'));
    }
}

export class TestTerminalInstanceService implements ITerminalInstanceService {
    onDidCreateInstance = Event.None;
    onDidRegisterBackend = Event.None;
    declare readonly _serviceBrand: undefined;

    convertProfileToShellLaunchConfig(
        _shellLaunchConfigOrProfile?: IShellLaunchConfig | ITerminalProfile,
        _cwd?: string | URI
    ): IShellLaunchConfig {
        throw new Error('Method not implemented.');
    }
    preparePathForTerminalAsync(
        _path: string,
        _executable: string | undefined,
        _title: string,
        _shellType: TerminalShellType,
        _remoteAuthority: string | undefined
    ): Promise<string> {
        throw new Error('Method not implemented.');
    }
    createInstance(_options: ICreateTerminalOptions, _target: TerminalLocation): ITerminalInstance {
        throw new Error('Method not implemented.');
    }
    getBackend(_remoteAuthority?: string): Promise<ITerminalBackend | undefined> {
        return Promise.reject(new Error('Method not implemented.'));
    }
    didRegisterBackend(_backend: ITerminalBackend): void {
        throw new Error('Method not implemented.');
    }
    getRegisteredBackends(): IterableIterator<ITerminalBackend> {
        throw new Error('Method not implemented.');
    }
}

export class TestTerminalEditorService implements ITerminalEditorService {
    _serviceBrand: undefined;
    activeInstance: ITerminalInstance | undefined;
    instances: readonly ITerminalInstance[] = [];
    onDidDisposeInstance = Event.None;
    onDidFocusInstance = Event.None;
    onDidChangeInstanceCapability = Event.None;
    onDidChangeActiveInstance = Event.None;
    onDidChangeInstances = Event.None;
    openEditor(_instance: ITerminalInstance, _editorOptions?: TerminalEditorLocation): Promise<void> {
        throw new Error('Method not implemented.');
    }
    detachInstance(_instance: ITerminalInstance): void {
        throw new Error('Method not implemented.');
    }
    splitInstance(
        _instanceToSplit: ITerminalInstance,
        _shellLaunchConfig?: IShellLaunchConfig
    ): Promise<ITerminalInstance> {
        throw new Error('Method not implemented.');
    }
    revealActiveEditor(_preserveFocus?: boolean): Promise<void> {
        throw new Error('Method not implemented.');
    }
    resolveResource(_instance: ITerminalInstance): URI {
        throw new Error('Method not implemented.');
    }
    reviveInput(_deserializedInput: IDeserializedTerminalEditorInput): TerminalEditorInput {
        throw new Error('Method not implemented.');
    }
    getInputFromResource(_resource: URI): TerminalEditorInput {
        throw new Error('Method not implemented.');
    }
    setActiveInstance(_instance: ITerminalInstance): void {
        throw new Error('Method not implemented.');
    }
    focusActiveInstance(): Promise<void> {
        throw new Error('Method not implemented.');
    }
    focusInstance(_instance: ITerminalInstance): Promise<void> {
        return Promise.reject(new Error('Method not implemented.'));
    }
    getInstanceFromResource(_resource: URI | undefined): ITerminalInstance | undefined {
        throw new Error('Method not implemented.');
    }
    focusFindWidget(): void {
        throw new Error('Method not implemented.');
    }
    hideFindWidget(): void {
        throw new Error('Method not implemented.');
    }
    findNext(): void {
        throw new Error('Method not implemented.');
    }
    findPrevious(): void {
        throw new Error('Method not implemented.');
    }
}

export class TestTerminalGroupService implements ITerminalGroupService {
    _serviceBrand: undefined;
    activeInstance: ITerminalInstance | undefined;
    instances: readonly ITerminalInstance[] = [];
    groups: readonly ITerminalGroup[] = [];
    activeGroup: ITerminalGroup | undefined;
    activeGroupIndex: number = 0;
    lastAccessedMenu: 'inline-tab' | 'tab-list' = 'inline-tab';
    onDidChangeActiveGroup = Event.None;
    onDidDisposeGroup = Event.None;
    onDidShow = Event.None;
    onDidChangeGroups = Event.None;
    onDidChangePanelOrientation = Event.None;
    onDidDisposeInstance = Event.None;
    onDidFocusInstance = Event.None;
    onDidChangeInstanceCapability = Event.None;
    onDidChangeActiveInstance = Event.None;
    onDidChangeInstances = Event.None;
    createGroup(_instance?: ITerminalInstance): ITerminalGroup {
        throw new Error('Method not implemented.');
    }
    getGroupForInstance(_instance: ITerminalInstance): ITerminalGroup | undefined {
        throw new Error('Method not implemented.');
    }
    moveGroup(_source: ITerminalInstance | ITerminalInstance[], _target: ITerminalInstance): void {
        throw new Error('Method not implemented.');
    }
    moveGroupToEnd(_source: ITerminalInstance | ITerminalInstance[]): void {
        throw new Error('Method not implemented.');
    }
    moveInstance(_source: ITerminalInstance, _target: ITerminalInstance, _side: 'before' | 'after'): void {
        throw new Error('Method not implemented.');
    }
    unsplitInstance(_instance: ITerminalInstance): void {
        throw new Error('Method not implemented.');
    }
    joinInstances(_instances: ITerminalInstance[]): void {
        throw new Error('Method not implemented.');
    }
    instanceIsSplit(_instance: ITerminalInstance): boolean {
        throw new Error('Method not implemented.');
    }
    getGroupLabels(): string[] {
        throw new Error('Method not implemented.');
    }
    setActiveGroupByIndex(_index: number): void {
        throw new Error('Method not implemented.');
    }
    setActiveGroupToNext(): void {
        throw new Error('Method not implemented.');
    }
    setActiveGroupToPrevious(): void {
        throw new Error('Method not implemented.');
    }
    setActiveInstanceByIndex(_terminalIndex: number): void {
        throw new Error('Method not implemented.');
    }
    setContainer(_container: HTMLElement): void {
        throw new Error('Method not implemented.');
    }
    showPanel(_focus?: boolean): Promise<void> {
        throw new Error('Method not implemented.');
    }
    hidePanel(): void {
        throw new Error('Method not implemented.');
    }
    focusTabs(): void {
        throw new Error('Method not implemented.');
    }
    focusHover(): void {
        throw new Error('Method not implemented.');
    }
    setActiveInstance(_instance: ITerminalInstance): void {
        throw new Error('Method not implemented.');
    }
    focusActiveInstance(): Promise<void> {
        throw new Error('Method not implemented.');
    }
    focusInstance(_instance: ITerminalInstance): Promise<void> {
        return Promise.reject(new Error('Method not implemented.'));
    }
    getInstanceFromResource(_resource: URI | undefined): ITerminalInstance | undefined {
        throw new Error('Method not implemented.');
    }
    focusFindWidget(): void {
        throw new Error('Method not implemented.');
    }
    hideFindWidget(): void {
        throw new Error('Method not implemented.');
    }
    findNext(): void {
        throw new Error('Method not implemented.');
    }
    findPrevious(): void {
        throw new Error('Method not implemented.');
    }
    updateVisibility(): void {
        throw new Error('Method not implemented.');
    }
}

export class TestTerminalProfileService implements ITerminalProfileService {
    _serviceBrand: undefined;
    availableProfiles: ITerminalProfile[] = [];
    contributedProfiles: IExtensionTerminalProfile[] = [];
    profilesReady: Promise<void> = Promise.resolve();
    onDidChangeAvailableProfiles = Event.None;
    getPlatformKey(): Promise<string> {
        throw new Error('Method not implemented.');
    }
    refreshAvailableProfiles(): void {
        throw new Error('Method not implemented.');
    }
    getDefaultProfileName(): string | undefined {
        throw new Error('Method not implemented.');
    }
    getDefaultProfile(): ITerminalProfile | undefined {
        throw new Error('Method not implemented.');
    }
    getContributedDefaultProfile(
        _shellLaunchConfig: IShellLaunchConfig
    ): Promise<IExtensionTerminalProfile | undefined> {
        throw new Error('Method not implemented.');
    }
    registerContributedProfile(_args: IRegisterContributedProfileArgs): Promise<void> {
        throw new Error('Method not implemented.');
    }
    registerInternalContributedProfile(_profile: IExtensionTerminalProfile): IDisposable {
        return Disposable.None;
    }
    getContributedProfileProvider(_extensionIdentifier: string, _id: string): ITerminalProfileProvider | undefined {
        throw new Error('Method not implemented.');
    }
    registerTerminalProfileProvider(
        _extensionIdentifier: string,
        _id: string,
        _profileProvider: ITerminalProfileProvider
    ): IDisposable {
        throw new Error('Method not implemented.');
    }
    overrideDefaultProfile(_extensionIdentifier: string, _id: string): IDisposable {
        return Disposable.None;
    }
}

export class TestTerminalProfileResolverService implements ITerminalProfileResolverService {
    _serviceBrand: undefined;
    defaultProfileName = '';
    resolveIcon(_shellLaunchConfig: IShellLaunchConfig): void {}
    async resolveShellLaunchConfig(
        _shellLaunchConfig: IShellLaunchConfig,
        _options: IShellLaunchConfigResolveOptions
    ): Promise<void> {}
    getDefaultProfile(_options: IShellLaunchConfigResolveOptions): Promise<ITerminalProfile> {
        return Promise.resolve({ path: '/default', profileName: 'Default', isDefault: true });
    }
    getDefaultShell(_options: IShellLaunchConfigResolveOptions): Promise<string> {
        return Promise.resolve('/default');
    }
    getDefaultShellArgs(_options: IShellLaunchConfigResolveOptions): Promise<string | string[]> {
        return Promise.resolve([]);
    }
    getDefaultIcon(): TerminalIcon & ThemeIcon {
        return Codicon.terminal;
    }
    getEnvironment(): Promise<IProcessEnvironment> {
        return Promise.resolve(env);
    }
    getSafeConfigValue(_key: string, _os: OperatingSystem): unknown {
        return undefined;
    }
    getSafeConfigValueFullKey(_key: string): unknown {
        return undefined;
    }
    createProfileFromShellAndShellArgs(_shell?: unknown, _shellArgs?: unknown): Promise<string | ITerminalProfile> {
        throw new Error('Method not implemented.');
    }
}

export class TestTerminalConfigurationService extends TerminalConfigurationService {
    get fontMetrics() {
        return this._fontMetrics;
    }
    setConfig(config: Partial<ITerminalConfiguration>) {
        this._config = upcastPartial(config);
    }
}

export class TestQuickInputService implements IQuickInputService {
    declare readonly _serviceBrand: undefined;

    readonly onShow = Event.None;
    readonly onHide = Event.None;

    readonly alignment = observableValue('TestQuickInputService.alignment', 'top' as QuickInputAlignment);
    readonly currentQuickInput = undefined;
    readonly quickAccess = undefined!;
    backButton!: IQuickInputButton;

    withQuickInputAnchor<T>(
        _anchor: IQuickInput['anchor'],
        _anchorPosition: IQuickInput['anchorPosition'],
        operation: () => Promise<T>
    ): Promise<T> {
        return operation();
    }

    pick<T extends IQuickPickItem>(
        picks: Promise<QuickPickInput<T>[]> | QuickPickInput<T>[],
        options?: IPickOptions<T> & { canPickMany: true },
        token?: CancellationToken
    ): Promise<T[]>;
    pick<T extends IQuickPickItem>(
        picks: Promise<QuickPickInput<T>[]> | QuickPickInput<T>[],
        options?: IPickOptions<T> & { canPickMany: false },
        token?: CancellationToken
    ): Promise<T>;
    pick<T extends IQuickPickItem>(
        picks: Promise<QuickPickInput<T>[]> | QuickPickInput<T>[],
        _options?: Omit<IPickOptions<T>, 'canPickMany'>,
        _token?: CancellationToken
    ): Promise<IQuickPickItem | IQuickPickItem[] | undefined> {
        return asPromise(() => {
            if (Array.isArray(picks)) {
                return { label: 'selectedPick', description: 'pick description', value: 'selectedPick' };
            } else {
                return undefined;
            }
        });
    }

    input(options?: IInputOptions, _token?: CancellationToken): Promise<string> {
        return asPromise(() => {
            return options ? 'resolved' + options.prompt : 'resolved';
        });
    }

    createQuickPick<T extends IQuickPickItem>(): IQuickPick<T, { useSeparators: boolean }> {
        throw new Error('not implemented.');
    }
    createInputBox(): IInputBox {
        throw new Error('not implemented.');
    }
    createQuickWidget(): IQuickWidget {
        throw new Error('Method not implemented.');
    }
    createQuickTree<T extends IQuickTreeItem>(): IQuickTree<T> {
        throw new Error('not implemented.');
    }
    focus(): void {
        throw new Error('not implemented.');
    }
    toggle(): void {
        throw new Error('not implemented.');
    }
    navigate(_next: boolean, _quickNavigate?: IQuickNavigateConfiguration): void {
        throw new Error('not implemented.');
    }
    accept(): Promise<void> {
        throw new Error('not implemented.');
    }
    back(): Promise<void> {
        throw new Error('not implemented.');
    }
    cancel(): Promise<void> {
        throw new Error('not implemented.');
    }
    setAlignment(_alignment: 'top' | 'center' | { top: number; left: number }): void {
        throw new Error('not implemented.');
    }
    toggleHover(): void {
        throw new Error('not implemented.');
    }
}

class TestLanguageDetectionService implements ILanguageDetectionService {
    declare readonly _serviceBrand: undefined;

    isEnabledForLanguage(_languageId: string): boolean {
        return false;
    }
    detectLanguage(_resource: URI, _supportedLangs?: string[]): Promise<string | undefined> {
        return Promise.resolve(undefined);
    }
}

export class TestRemoteAgentService implements IRemoteAgentService {
    declare readonly _serviceBrand: undefined;

    getConnection(): IRemoteAgentConnection | null {
        return null;
    }
    getEnvironment(): Promise<IRemoteAgentEnvironment | null> {
        return Promise.resolve(null);
    }
    getRawEnvironment(): Promise<IRemoteAgentEnvironment | null> {
        return Promise.resolve(null);
    }
    getExtensionHostExitInfo(_reconnectionToken: string): Promise<IExtensionHostExitInfo | null> {
        return Promise.resolve(null);
    }
    getDiagnosticInfo(_options: IDiagnosticInfoOptions): Promise<IDiagnosticInfo | undefined> {
        return Promise.resolve(undefined);
    }
    getRoundTripTime(): Promise<number | undefined> {
        return Promise.resolve(undefined);
    }
    async endConnection(): Promise<void> {}
}

export class TestRemoteExtensionsScannerService implements IRemoteExtensionsScannerService {
    declare readonly _serviceBrand: undefined;
    scanExtensions(): Promise<IExtensionDescription[]> {
        throw new Error('Method not implemented.');
    }
}

export class TestWorkbenchExtensionEnablementService implements IWorkbenchExtensionEnablementService {
    _serviceBrand: undefined;
    onEnablementChanged = Event.None;
    getEnablementState(_extension: IExtension): EnablementState {
        return EnablementState.EnabledGlobally;
    }
    getEnablementStates(
        _extensions: IExtension[],
        _workspaceTypeOverrides?: { trusted?: boolean | undefined }
    ): EnablementState[] {
        return [];
    }
    getDependenciesEnablementStates(_extension: IExtension): [IExtension, EnablementState][] {
        return [];
    }
    canChangeEnablement(_extension: IExtension): boolean {
        return true;
    }
    canChangeWorkspaceEnablement(_extension: IExtension): boolean {
        return true;
    }
    isEnabled(_extension: IExtension): boolean {
        return true;
    }
    isEnabledEnablementState(_enablementState: EnablementState): boolean {
        return true;
    }
    isDisabledGlobally(_extension: IExtension): boolean {
        return false;
    }
    setEnablement(_extensions: IExtension[], _state: EnablementState): Promise<boolean[]> {
        return Promise.resolve([]);
    }
    async updateExtensionsEnablementsWhenWorkspaceTrustChanges(): Promise<void> {}
}

export class TestWorkbenchExtensionManagementService implements IWorkbenchExtensionManagementService {
    _serviceBrand: undefined;
    onInstallExtension = Event.None;
    onDidInstallExtensions = Event.None;
    onUninstallExtension = Event.None;
    onDidUninstallExtension = Event.None;
    onDidUpdateExtensionMetadata = Event.None;
    onProfileAwareInstallExtension = Event.None;
    onProfileAwareDidInstallExtensions = Event.None;
    onProfileAwareUninstallExtension = Event.None;
    onProfileAwareDidUninstallExtension = Event.None;
    onDidProfileAwareUninstallExtensions = Event.None;
    onProfileAwareDidUpdateExtensionMetadata = Event.None;
    onDidChangeProfile = Event.None;
    onDidEnableExtensions = Event.None;
    preferPreReleases = true;
    installVSIX(
        _location: URI,
        _manifest: Readonly<IRelaxedExtensionManifest>,
        _installOptions?: InstallOptions
    ): Promise<ILocalExtension> {
        throw new Error('Method not implemented.');
    }
    installFromLocation(_location: URI): Promise<ILocalExtension> {
        throw new Error('Method not implemented.');
    }
    installGalleryExtensions(_extensions: InstallExtensionInfo[]): Promise<InstallExtensionResult[]> {
        throw new Error('Method not implemented.');
    }
    updateFromGallery(
        gallery: IGalleryExtension,
        extension: ILocalExtension,
        _installOptions?: InstallOptions
    ): Promise<ILocalExtension> {
        return Promise.resolve(extension);
    }
    zip(_extension: ILocalExtension): Promise<URI> {
        throw new Error('Method not implemented.');
    }
    getManifest(_vsix: URI): Promise<Readonly<IRelaxedExtensionManifest>> {
        throw new Error('Method not implemented.');
    }
    install(_vsix: URI, _options?: InstallOptions): Promise<ILocalExtension> {
        throw new Error('Method not implemented.');
    }
    isAllowed(): true | IMarkdownString {
        return true;
    }
    canInstall(_extension: IGalleryExtension): Promise<true> {
        return Promise.resolve(true);
    }
    installFromGallery(_extension: IGalleryExtension, _options?: InstallOptions): Promise<ILocalExtension> {
        throw new Error('Method not implemented.');
    }
    uninstall(_extension: ILocalExtension, _options?: UninstallOptions): Promise<void> {
        throw new Error('Method not implemented.');
    }
    uninstallExtensions(_extensions: UninstallExtensionInfo[]): Promise<void> {
        throw new Error('Method not implemented.');
    }
    getInstalled(_type?: ExtensionType): Promise<ILocalExtension[]> {
        return Promise.resolve([]);
    }
    getExtensionsControlManifest(): Promise<IExtensionsControlManifest> {
        throw new Error('Method not implemented.');
    }
    updateMetadata(local: ILocalExtension, _metadata: Partial<Metadata>): Promise<ILocalExtension> {
        return Promise.resolve(local);
    }
    registerParticipant(_pariticipant: IExtensionManagementParticipant): void {}
    getTargetPlatform(): Promise<TargetPlatform> {
        return asPromise(() => {
            return TargetPlatform.UNDEFINED;
        });
    }
    async cleanUp(): Promise<void> {}
    download(): Promise<URI> {
        throw new Error('Method not implemented.');
    }
    copyExtensions(): Promise<void> {
        throw new Error('Not Supported');
    }
    toggleApplicationScope(): Promise<ILocalExtension> {
        throw new Error('Not Supported');
    }
    installExtensionsFromProfile(): Promise<ILocalExtension[]> {
        throw new Error('Not Supported');
    }
    whenProfileChanged(_from: IUserDataProfile, _to: IUserDataProfile): Promise<void> {
        throw new Error('Not Supported');
    }
    getInstalledWorkspaceExtensionLocations(): URI[] {
        throw new Error('Method not implemented.');
    }
    getInstalledWorkspaceExtensions(): Promise<ILocalExtension[]> {
        throw new Error('Method not implemented.');
    }
    installResourceExtension(): Promise<ILocalExtension> {
        throw new Error('Method not implemented.');
    }
    getExtensions(): Promise<IResourceExtension[]> {
        throw new Error('Method not implemented.');
    }
    resetPinnedStateForAllUserExtensions(_pinned: boolean): Promise<void> {
        throw new Error('Method not implemented.');
    }
    getInstallableServers(_extension: IGalleryExtension): Promise<IExtensionManagementServer[]> {
        throw new Error('Method not implemented.');
    }
    isPublisherTrusted(_extension: IGalleryExtension): boolean {
        return false;
    }
    getTrustedPublishers() {
        return [];
    }
    trustPublishers(): void {}
    untrustPublishers(): void {}
    async requestPublisherTrust(_extensions: InstallExtensionInfo[]): Promise<void> {}
}

export async function workbenchTeardown(instantiationService: IInstantiationService): Promise<void> {
    return instantiationService.invokeFunction(async (accessor) => {
        const workingCopyService = accessor.get(IWorkingCopyService);
        const editorGroupService = accessor.get(IEditorGroupsService);

        for (const workingCopy of workingCopyService.workingCopies) {
            await workingCopy.revert();
        }

        for (const group of editorGroupService.groups) {
            await group.closeAllEditors();
        }

        for (const group of editorGroupService.groups) {
            editorGroupService.removeGroup(group);
        }
    });
}

export class TestContextMenuService implements IContextMenuService {
    _serviceBrand: undefined;

    readonly onDidShowContextMenu = Event.None;
    readonly onDidHideContextMenu = Event.None;

    showContextMenu(_delegate: IContextMenuDelegate | IContextMenuMenuDelegate): void {
        throw new Error('Method not implemented.');
    }
}

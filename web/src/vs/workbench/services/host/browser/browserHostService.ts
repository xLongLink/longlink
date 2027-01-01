/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    addDisposableListener,
    addDisposableThrottledListener,
    detectFullscreen,
    disposableWindowInterval,
    EventType,
    getActiveDocument,
    getActiveWindow,
    getWindowId,
    getWindows as getDOMWindows,
    ModifierKeyEmitter,
    onDidRegisterWindow,
    trackFocus
} from '@vswork/core/browser/dom.js';
import { DomEmitter } from '@vswork/core/browser/event.js';
import { isAuxiliaryWindow, mainWindow } from '@vswork/core/browser/window.js';
import { coalesce } from '@vswork/core/common/arrays.js';
import { asPromise } from '@vswork/core/common/async.js';
import { VSBuffer } from '@vswork/core/common/buffer.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { memoize } from '@vswork/core/common/decorators.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { parseLineAndColumnAware } from '@vswork/core/common/extpath.js';
import { MarkdownString } from '@vswork/core/common/htmlContent.js';
import { Disposable, DisposableSet, DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { isIOS, isMacintosh } from '@vswork/core/common/platform.js';
import Severity from '@vswork/core/common/severity.js';
import { isUndefined } from '@vswork/core/common/types.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { ServicesAccessor } from '@vswork/editor/browser/editorExtensions.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { ITextEditorOptions } from '@vswork/platform/editor/common/editor.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILabelService, Verbosity } from '@vswork/platform/label/common/label.js';
import { ILayoutService } from '@vswork/platform/layout/browser/layoutService.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IUserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfile.js';
import {
    IFileToOpen,
    IOpenedAuxiliaryWindow,
    IOpenedMainWindow,
    IOpenEmptyWindowOptions,
    IOpenWindowOptions,
    IPathData,
    isFileToOpen,
    isFolderToOpen,
    isWorkspaceToOpen,
    IWindowOpenable,
    IWindowSettings
} from '@vswork/platform/window/common/window.js';
import {
    isTemporaryWorkspace,
    IWorkspaceContextService,
    toWorkspaceIdentifier
} from '@vswork/platform/workspace/common/workspace.js';
import { getWorkspaceIdentifier } from '@vswork/platform/workspaces/common/workspaceIdentifier.js';
import { IWorkspaceFolderCreationData } from '@vswork/platform/workspaces/common/workspaces.js';

import { whenEditorClosed } from '@/vs/workbench/browser/editor.js';
import { IWorkspace, IWorkspaceProvider } from '@/vs/workbench/browser/web.api.js';
import { isResourceEditorInput, pathsToEditors } from '@/vs/workbench/common/editor.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { IBrowserWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/browser/environmentService.js';
import { BrowserLifecycleService } from '@/vs/workbench/services/lifecycle/browser/lifecycleService.js';
import { BeforeShutdownEvent, ILifecycleService, ShutdownReason } from '@/vs/workbench/services/lifecycle/common/lifecycle.js';
import { IWorkspaceEditingService } from '@/vs/workbench/services/workspaces/common/workspaceEditing.js';
import { IHostService, IToastOptions, IToastResult } from '@/vs/workbench/services/host/browser/host.js';
import { showBrowserToast } from '@/vs/workbench/services/host/browser/toasts.js';

enum HostShutdownReason {
    /**
     * An unknown shutdown reason.
     */
    Unknown = 1,

    /**
     * A shutdown that was potentially triggered by keyboard use.
     */
    Keyboard = 2,

    /**
     * An explicit shutdown via code.
     */
    Api = 3
}

export class BrowserHostService extends Disposable implements IHostService {
    declare readonly _serviceBrand: undefined;

    private workspaceProvider: IWorkspaceProvider;

    private shutdownReason = HostShutdownReason.Unknown;

    constructor(
        @ILayoutService private readonly layoutService: ILayoutService,
        @IConfigurationService
        private readonly configurationService: IConfigurationService,
        @IFileService private readonly fileService: IFileService,
        @ILabelService private readonly labelService: ILabelService,
        @IBrowserWorkbenchEnvironmentService
        private readonly environmentService: IBrowserWorkbenchEnvironmentService,
        @IInstantiationService
        private readonly instantiationService: IInstantiationService,
        @ILifecycleService
        private readonly lifecycleService: BrowserLifecycleService,
        @ILogService private readonly logService: ILogService,
        @IDialogService private readonly dialogService: IDialogService,
        @IWorkspaceContextService
        private readonly contextService: IWorkspaceContextService,
        @IUserDataProfilesService
        private readonly userDataProfilesService: IUserDataProfilesService
    ) {
        super();

        if (environmentService.options?.workspaceProvider) {
            this.workspaceProvider = environmentService.options.workspaceProvider;
        } else {
            this.workspaceProvider = new (class implements IWorkspaceProvider {
                readonly workspace = undefined;
                readonly trusted = undefined;
                open() {
                    return Promise.resolve(true);
                }
            })();
        }

        this.registerListeners();
    }

    private registerListeners(): void {
        // Veto shutdown depending on `window.confirmBeforeClose` setting
        this._register(this.lifecycleService.onBeforeShutdown((e) => this.onBeforeShutdown(e)));

        // Track modifier keys to detect keybinding usage
        this._register(ModifierKeyEmitter.getInstance().event(() => this.updateShutdownReasonFromEvent()));

        // Make sure to hide all toasts when the window gains focus
        this._register(
            this.onDidChangeFocus((focus) => {
                if (focus) {
                    this.clearToasts()?.catch(onUnexpectedError);
                }
            })
        );
    }

    private onBeforeShutdown(e: BeforeShutdownEvent): void {
        switch (this.shutdownReason) {
            // Unknown / Keyboard shows veto depending on setting
            case HostShutdownReason.Unknown:
            case HostShutdownReason.Keyboard: {
                const confirmBeforeClose = this.configurationService.getValue('window.confirmBeforeClose');
                if (
                    confirmBeforeClose === 'always' ||
                    (confirmBeforeClose === 'keyboardOnly' && this.shutdownReason === HostShutdownReason.Keyboard)
                ) {
                    e.veto(true, 'veto.confirmBeforeClose');
                }
                break;
            }
            // Api never shows veto
            case HostShutdownReason.Api:
                break;
        }

        // Unset for next shutdown
        this.shutdownReason = HostShutdownReason.Unknown;
    }

    private updateShutdownReasonFromEvent(): void {
        if (this.shutdownReason === HostShutdownReason.Api) {
            return; // do not overwrite any explicitly set shutdown reason
        }

        if (ModifierKeyEmitter.getInstance().isModifierPressed) {
            this.shutdownReason = HostShutdownReason.Keyboard;
        } else {
            this.shutdownReason = HostShutdownReason.Unknown;
        }
    }

    //#region Focus

    @memoize
    get onDidChangeFocus(): Event<boolean> {
        const emitter = this._register(new Emitter<boolean>());

        this._register(
            Event.runAndSubscribe(
                onDidRegisterWindow,
                ({ window, disposables }) => {
                    const focusTracker = disposables.add(trackFocus(window));
                    const visibilityTracker = disposables.add(new DomEmitter(window.document, 'visibilitychange'));

                    Event.any(
                        Event.map(focusTracker.onDidFocus, () => this.hasFocus, disposables),
                        Event.map(focusTracker.onDidBlur, () => this.hasFocus, disposables),
                        Event.map(visibilityTracker.event, () => this.hasFocus, disposables),
                        Event.map(this.onDidChangeActiveWindow, () => this.hasFocus, disposables)
                    )((focus) => emitter.fire(focus), undefined, disposables);
                },
                { window: mainWindow, disposables: this._store }
            )
        );

        return Event.latch(emitter.event, undefined, this._store);
    }

    get hasFocus(): boolean {
        return getActiveDocument().hasFocus();
    }

    hadLastFocus(): Promise<boolean> {
        return Promise.resolve(true);
    }

    focus(targetWindow: Window): Promise<void> {
        return asPromise(() => {
            targetWindow.focus();
        });
    }

    //#endregion

    //#region Window

    @memoize
    get onDidChangeActiveWindow(): Event<number> {
        const emitter = this._register(new Emitter<number>());

        this._register(
            Event.runAndSubscribe(
                onDidRegisterWindow,
                ({ window, disposables }) => {
                    const windowId = getWindowId(window);

                    // Emit via focus tracking
                    const focusTracker = disposables.add(trackFocus(window));
                    disposables.add(focusTracker.onDidFocus(() => emitter.fire(windowId)));

                    // Emit via interval: immediately when opening an auxiliary window,
                    // it is possible that document focus has not yet changed, so we
                    // poll for a while to ensure we catch the event.
                    if (isAuxiliaryWindow(window)) {
                        disposables.add(
                            disposableWindowInterval(
                                window,
                                () => {
                                    const hasFocus = window.document.hasFocus();
                                    if (hasFocus) {
                                        emitter.fire(windowId);
                                    }

                                    return hasFocus;
                                },
                                100,
                                20
                            )
                        );
                    }
                },
                { window: mainWindow, disposables: this._store }
            )
        );

        return Event.latch(emitter.event, undefined, this._store);
    }

    @memoize
    get onDidChangeFullScreen(): Event<{ windowId: number; fullscreen: boolean }> {
        const emitter = this._register(new Emitter<{ windowId: number; fullscreen: boolean }>());

        this._register(
            Event.runAndSubscribe(
                onDidRegisterWindow,
                ({ window, disposables }) => {
                    const windowId = getWindowId(window);
                    const viewport =
                        isIOS && window.visualViewport
                            ? window.visualViewport /** Visual viewport */
                            : window; /** Layout viewport */

                    // Fullscreen (Browser)
                    for (const event of [EventType.FULLSCREEN_CHANGE, EventType.WK_FULLSCREEN_CHANGE]) {
                        disposables.add(
                            addDisposableListener(window.document, event, () =>
                                emitter.fire({ windowId, fullscreen: !!detectFullscreen(window) })
                            )
                        );
                    }

                    // Fullscreen (Native)
                    disposables.add(
                        addDisposableThrottledListener(
                            viewport,
                            EventType.RESIZE,
                            () => emitter.fire({ windowId, fullscreen: !!detectFullscreen(window) }),
                            undefined,
                            isMacintosh ? 2000 /* adjust for macOS animation */ : 800 /* can be throttled */
                        )
                    );
                },
                { window: mainWindow, disposables: this._store }
            )
        );

        return emitter.event;
    }

    openWindow(options?: IOpenEmptyWindowOptions): Promise<void>;
    openWindow(toOpen: IWindowOpenable[], options?: IOpenWindowOptions): Promise<void>;
    openWindow(arg1?: IOpenEmptyWindowOptions | IWindowOpenable[], arg2?: IOpenWindowOptions): Promise<void> {
        if (Array.isArray(arg1)) {
            return asPromise(() => this.doOpenWindow(arg1, arg2));
        }

        return this.doOpenEmptyWindow(arg1);
    }

    private doOpenWindow(toOpen: IWindowOpenable[], options?: IOpenWindowOptions): void {
        const payload = this.preservePayload(false /* not an empty window */, options);
        const fileOpenables: IFileToOpen[] = [];

        const foldersToAdd: IWorkspaceFolderCreationData[] = [];
        const foldersToRemove: URI[] = [];

        for (const openable of toOpen) {
            openable.label = openable.label || this.getRecentLabel(openable);

            // Folder
            if (isFolderToOpen(openable)) {
                if (options?.addMode) {
                    foldersToAdd.push({ uri: openable.folderUri });
                } else if (options?.removeMode) {
                    foldersToRemove.push(openable.folderUri);
                } else {
                    this.doOpen(
                        { folderUri: openable.folderUri },
                        { reuse: this.shouldReuse(options, false /* no file */), payload }
                    )?.catch(onUnexpectedError);
                }
            }

            // Workspace
            else if (isWorkspaceToOpen(openable)) {
                this.doOpen(
                    { workspaceUri: openable.workspaceUri },
                    { reuse: this.shouldReuse(options, false /* no file */), payload }
                )?.catch(onUnexpectedError);
            }

            // File (handled later in bulk)
            else if (isFileToOpen(openable)) {
                fileOpenables.push(openable);
            }
        }

        // Handle Folders to add or remove
        if (foldersToAdd.length > 0 || foldersToRemove.length > 0) {
            this.withServices(async (accessor) => {
                const workspaceEditingService: IWorkspaceEditingService = accessor.get(IWorkspaceEditingService);
                if (foldersToAdd.length > 0) {
                    await workspaceEditingService.addFolders(foldersToAdd);
                }

                if (foldersToRemove.length > 0) {
                    await workspaceEditingService.removeFolders(foldersToRemove, { force: true });
                }
            });
        }

        // Handle Files
        if (fileOpenables.length > 0) {
            this.withServices(async (accessor) => {
                const editorService = accessor.get(IEditorService);

                // Support mergeMode
                if (options?.mergeMode && fileOpenables.length === 4) {
                    const editors = coalesce(await pathsToEditors(fileOpenables, this.fileService, this.logService));
                    if (
                        editors.length !== 4 ||
                        !isResourceEditorInput(editors[0]) ||
                        !isResourceEditorInput(editors[1]) ||
                        !isResourceEditorInput(editors[2]) ||
                        !isResourceEditorInput(editors[3])
                    ) {
                        return; // invalid resources
                    }

                    // Same Window: open via editor service in current window
                    if (this.shouldReuse(options, true /* file */)) {
                        editorService
                            .openEditor({
                                input1: { resource: editors[0].resource },
                                input2: { resource: editors[1].resource },
                                base: { resource: editors[2].resource },
                                result: { resource: editors[3].resource },
                                options: { pinned: true }
                            })
                            ?.catch(onUnexpectedError);
                    }

                    // New Window: open into empty window
                    else {
                        const environment = new Map<string, string>();
                        environment.set('mergeFile1', editors[0].resource.toString());
                        environment.set('mergeFile2', editors[1].resource.toString());
                        environment.set('mergeFileBase', editors[2].resource.toString());
                        environment.set('mergeFileResult', editors[3].resource.toString());

                        this.doOpen(undefined, { payload: Array.from(environment.entries()) })?.catch(
                            onUnexpectedError
                        );
                    }
                }

                // Support diffMode
                else if (options?.diffMode && fileOpenables.length === 2) {
                    const editors = coalesce(await pathsToEditors(fileOpenables, this.fileService, this.logService));
                    if (
                        editors.length !== 2 ||
                        !isResourceEditorInput(editors[0]) ||
                        !isResourceEditorInput(editors[1])
                    ) {
                        return; // invalid resources
                    }

                    // Same Window: open via editor service in current window
                    if (this.shouldReuse(options, true /* file */)) {
                        editorService
                            .openEditor({
                                original: { resource: editors[0].resource },
                                modified: { resource: editors[1].resource },
                                options: { pinned: true }
                            })
                            ?.catch(onUnexpectedError);
                    }

                    // New Window: open into empty window
                    else {
                        const environment = new Map<string, string>();
                        environment.set('diffFileSecondary', editors[0].resource.toString());
                        environment.set('diffFilePrimary', editors[1].resource.toString());

                        this.doOpen(undefined, { payload: Array.from(environment.entries()) })?.catch(
                            onUnexpectedError
                        );
                    }
                }

                // Just open normally
                else {
                    for (const openable of fileOpenables) {
                        // Same Window: open via editor service in current window
                        if (this.shouldReuse(options, true /* file */)) {
                            let openables: IPathData<ITextEditorOptions>[];

                            // Support: --goto parameter to open on line/col
                            if (options?.gotoLineMode) {
                                const pathColumnAware = parseLineAndColumnAware(openable.fileUri.path);
                                openables = [
                                    {
                                        fileUri: openable.fileUri.with({ path: pathColumnAware.path }),
                                        options: {
                                            selection: !isUndefined(pathColumnAware.line)
                                                ? {
                                                      startLineNumber: pathColumnAware.line,
                                                      startColumn: pathColumnAware.column || 1
                                                  }
                                                : undefined
                                        }
                                    }
                                ];
                            } else {
                                openables = [openable];
                            }

                            editorService
                                .openEditors(
                                    coalesce(await pathsToEditors(openables, this.fileService, this.logService)),
                                    undefined,
                                    { validateTrust: true }
                                )
                                ?.catch(onUnexpectedError);
                        }

                        // New Window: open into empty window
                        else {
                            const environment = new Map<string, string>();
                            environment.set('openFile', openable.fileUri.toString());

                            if (options?.gotoLineMode) {
                                environment.set('gotoLineMode', 'true');
                            }

                            this.doOpen(undefined, { payload: Array.from(environment.entries()) })?.catch(
                                onUnexpectedError
                            );
                        }
                    }
                }

                // Support wait mode
                const waitMarkerFileURI = options?.waitMarkerFileURI;
                if (waitMarkerFileURI) {
                    (async () => {
                        // Wait for the resources to be closed in the text editor...
                        const filesToWaitFor: URI[] = [];
                        if (options.mergeMode) {
                            filesToWaitFor.push(fileOpenables[3].fileUri /* [3] is the resulting merge file */);
                        } else {
                            // Support: --goto parameter where line/col got stripped from the opened editors
                            const stripLineAndColumn =
                                options.gotoLineMode && !(options.diffMode && fileOpenables.length === 2);
                            filesToWaitFor.push(
                                ...fileOpenables.map(({ fileUri }) =>
                                    stripLineAndColumn
                                        ? fileUri.with({ path: parseLineAndColumnAware(fileUri.path).path })
                                        : fileUri
                                )
                            );
                        }
                        await this.instantiationService.invokeFunction((accessor) =>
                            whenEditorClosed(accessor, filesToWaitFor)
                        );

                        // ...before deleting the wait marker file
                        await this.fileService.del(waitMarkerFileURI);
                    })().catch(onUnexpectedError);
                }
            });
        }
    }

    private withServices(fn: (accessor: ServicesAccessor) => unknown): void {
        // Host service is used in a lot of contexts and some services
        // need to be resolved dynamically to avoid cyclic dependencies
        // (https://github.com/microsoft/vscode/issues/108522)
        this.instantiationService.invokeFunction((accessor) => fn(accessor));
    }

    private preservePayload(isEmptyWindow: boolean, options?: IOpenWindowOptions): Array<unknown> | undefined {
        // Selectively copy payload: for now only extension debugging properties are considered
        const newPayload: Array<unknown> = [];
        if (!isEmptyWindow && this.environmentService.extensionDevelopmentLocationURI) {
            newPayload.push([
                'extensionDevelopmentPath',
                this.environmentService.extensionDevelopmentLocationURI.toString()
            ]);

            if (this.environmentService.debugExtensionHost.debugId) {
                newPayload.push(['debugId', this.environmentService.debugExtensionHost.debugId]);
            }

            if (this.environmentService.debugExtensionHost.port) {
                newPayload.push(['inspect-brk-extensions', String(this.environmentService.debugExtensionHost.port)]);
            }
        }

        const newWindowProfile = options?.forceProfile
            ? this.userDataProfilesService.profiles.find((profile) => profile.name === options?.forceProfile)
            : undefined;
        if (newWindowProfile && !newWindowProfile.isDefault) {
            newPayload.push(['profile', newWindowProfile.name]);
        }

        return newPayload.length ? newPayload : undefined;
    }

    private getRecentLabel(openable: IWindowOpenable): string {
        if (isFolderToOpen(openable)) {
            return this.labelService.getWorkspaceLabel(openable.folderUri, { verbose: Verbosity.LONG });
        }

        if (isWorkspaceToOpen(openable)) {
            return this.labelService.getWorkspaceLabel(getWorkspaceIdentifier(openable.workspaceUri), {
                verbose: Verbosity.LONG
            });
        }

        return this.labelService.getUriLabel(openable.fileUri, { appendWorkspaceSuffix: true });
    }

    private shouldReuse(
        options: IOpenWindowOptions = Object.create(null) as IOpenWindowOptions,
        isFile: boolean
    ): boolean {
        if (options.waitMarkerFileURI) {
            return true; // always handle --wait in same window
        }

        const windowConfig = this.configurationService.getValue<IWindowSettings | undefined>('window');
        const openInNewWindowConfig = isFile
            ? windowConfig?.openFilesInNewWindow || 'off' /* default */
            : windowConfig?.openFoldersInNewWindow || 'default'; /* default */

        let openInNewWindow = (options.preferNewWindow || !!options.forceNewWindow) && !options.forceReuseWindow;
        if (
            !options.forceNewWindow &&
            !options.forceReuseWindow &&
            (openInNewWindowConfig === 'on' || openInNewWindowConfig === 'off')
        ) {
            openInNewWindow = openInNewWindowConfig === 'on';
        }

        return !openInNewWindow;
    }

    private async doOpenEmptyWindow(options?: IOpenEmptyWindowOptions): Promise<void> {
        return this.doOpen(undefined, {
            reuse: options?.forceReuseWindow,
            payload: this.preservePayload(true /* empty window */, options)
        });
    }

    private async doOpen(workspace: IWorkspace, options?: { reuse?: boolean; payload?: object }): Promise<void> {
        // When we are in a temporary workspace and are asked to open a local folder
        // we swap that folder into the workspace to avoid a window reload. Access
        // to local resources is only possible without a window reload because it
        // needs user activation.
        if (
            workspace &&
            isFolderToOpen(workspace) &&
            workspace.folderUri.scheme === Schemas.file &&
            isTemporaryWorkspace(this.contextService.getWorkspace())
        ) {
            this.withServices(async (accessor) => {
                const workspaceEditingService: IWorkspaceEditingService = accessor.get(IWorkspaceEditingService);

                await workspaceEditingService.updateFolders(
                    0,
                    this.contextService.getWorkspace().folders.length,
                    [{ uri: workspace.folderUri }],
                    { force: true }
                );
            });

            return;
        }

        // We know that `workspaceProvider.open` will trigger a shutdown
        // with `options.reuse` so we handle this expected shutdown
        if (options?.reuse) {
            await this.handleExpectedShutdown(ShutdownReason.LOAD);
        }

        const opened = await this.workspaceProvider.open(workspace, options);
        if (!opened) {
            await this.dialogService.prompt({
                type: Severity.Warning,
                message: workspace
                    ? localize(
                          'unableToOpenExternalWorkspace',
                          "The browser blocked opening a new tab or window for '{0}'. Press 'Retry' to try again.",
                          this.getRecentLabel(workspace)
                      )
                    : localize(
                          'unableToOpenExternal',
                          "The browser blocked opening a new tab or window. Press 'Retry' to try again."
                      ),
                custom: {
                    markdownDetails: [
                        {
                            markdown: new MarkdownString(
                                localize(
                                    'unableToOpenWindowDetail',
                                    'Please allow pop-ups for this website in your [browser settings]({0}).',
                                    'https://aka.ms/allow-vscode-popup'
                                ),
                                true
                            )
                        }
                    ]
                },
                buttons: [
                    {
                        label: localize({ key: 'retry', comment: ['&& denotes a mnemonic'] }, '&&Retry'),
                        run: () => this.workspaceProvider.open(workspace, options)
                    }
                ],
                cancelButton: true
            });
        }
    }

    async toggleFullScreen(targetWindow: Window): Promise<void> {
        const target = this.layoutService.getContainer(targetWindow);

        // Chromium
        if (targetWindow.document.fullscreen !== undefined) {
            if (!targetWindow.document.fullscreen) {
                try {
                    return await target.requestFullscreen();
                } catch {
                    this.logService.warn('toggleFullScreen(): requestFullscreen failed'); // https://developer.mozilla.org/en-US/docs/Web/API/Element/requestFullscreen
                }
            } else {
                try {
                    return await targetWindow.document.exitFullscreen();
                } catch {
                    this.logService.warn('toggleFullScreen(): exitFullscreen failed');
                }
            }
        }

        // Safari and Edge 14 are all using webkit prefix

        interface WebkitDocument extends Document {
            webkitFullscreenElement: Element | null;
            webkitExitFullscreen(): Promise<void>;
            webkitIsFullScreen: boolean;
        }

        interface WebkitHTMLElement extends HTMLElement {
            webkitRequestFullscreen(): Promise<void>;
        }

        const webkitDocument = targetWindow.document as WebkitDocument;
        const webkitElement = target as WebkitHTMLElement;
        if (webkitDocument.webkitIsFullScreen !== undefined) {
            try {
                if (!webkitDocument.webkitIsFullScreen) {
                    webkitElement.webkitRequestFullscreen()?.catch(onUnexpectedError); // it's async, but doesn't return a real promise
                } else {
                    webkitDocument.webkitExitFullscreen()?.catch(onUnexpectedError); // it's async, but doesn't return a real promise
                }
            } catch {
                this.logService.warn('toggleFullScreen(): requestFullscreen/exitFullscreen failed');
            }
        }
    }

    async moveTop(_targetWindow: Window): Promise<void> {
        // There seems to be no API to bring a window to front in browsers
    }

    async setWindowDimmed(_targetWindow: Window, _dimmed: boolean): Promise<void> {
        // not supported in browser
    }

    getCursorScreenPoint(): Promise<undefined> {
        return Promise.resolve(undefined);
    }

    getWindows(options: { includeAuxiliaryWindows: true }): Promise<Array<IOpenedMainWindow | IOpenedAuxiliaryWindow>>;
    getWindows(options: { includeAuxiliaryWindows: false }): Promise<Array<IOpenedMainWindow>>;
    getWindows(options: {
        includeAuxiliaryWindows: boolean;
    }): Promise<Array<IOpenedMainWindow | IOpenedAuxiliaryWindow>> {
        return asPromise(() => {
            const activeWindow = getActiveWindow();
            const activeWindowId = getWindowId(activeWindow);

            // Main window
            const result: Array<IOpenedMainWindow | IOpenedAuxiliaryWindow> = [
                {
                    id: activeWindowId,
                    title: activeWindow.document.title,
                    workspace: toWorkspaceIdentifier(this.contextService.getWorkspace()),
                    dirty: false
                }
            ];

            // Auxiliary windows
            if (options.includeAuxiliaryWindows) {
                for (const { window } of getDOMWindows()) {
                    const windowId = getWindowId(window);
                    if (windowId !== activeWindowId && isAuxiliaryWindow(window)) {
                        result.push({ id: windowId, title: window.document.title, parentId: activeWindowId });
                    }
                }
            }

            return result;
        });
    }

    //#endregion

    //#region Lifecycle

    restart(): Promise<void> {
        return asPromise(() => {
            this.reload()?.catch(onUnexpectedError);
        });
    }

    async reload(): Promise<void> {
        await this.handleExpectedShutdown(ShutdownReason.RELOAD);

        mainWindow.location.reload();
    }

    async close(): Promise<void> {
        await this.handleExpectedShutdown(ShutdownReason.CLOSE);

        mainWindow.close();
    }

    async shutdown(): Promise<void> {
        return this.close();
    }

    async withExpectedShutdown<T>(expectedShutdownTask: () => Promise<T>): Promise<T> {
        const previousShutdownReason = this.shutdownReason;
        try {
            this.shutdownReason = HostShutdownReason.Api;
            return await expectedShutdownTask();
        } finally {
            this.shutdownReason = previousShutdownReason;
        }
    }

    private async handleExpectedShutdown(reason: ShutdownReason): Promise<void> {
        // Update shutdown reason in a way that we do
        // not show a dialog because this is a expected
        // shutdown.
        this.shutdownReason = HostShutdownReason.Api;

        // Signal shutdown reason to lifecycle
        return this.lifecycleService.withExpectedShutdown(reason);
    }

    //#endregion

    //#region Screenshots

    async getScreenshot(): Promise<VSBuffer | undefined> {
        // Gets a screenshot from the browser. This gets the screenshot via the browser's display
        // media API which will typically offer a picker of all available screens and windows for
        // the user to select. Using the video stream provided by the display media API, this will
        // capture a single frame of the video and convert it to a JPEG image.
        const store = new DisposableStore();

        // Create a video element to play the captured screen source
        const video = document.createElement('video');
        store.add(toDisposable(() => video.remove()));
        let stream: MediaStream | undefined;
        try {
            // Create a stream from the screen source (capture screen without audio)
            stream = await navigator.mediaDevices.getDisplayMedia({ audio: false, video: true });

            // Set the stream as the source of the video element
            video.srcObject = stream;
            video.play()?.catch(onUnexpectedError);

            // Wait for the video to load properly before capturing the screenshot
            await Promise.all([
                new Promise<void>((r) => {
                    store.add(addDisposableListener(video, 'loadedmetadata', () => r()));
                }),
                new Promise<void>((r) => {
                    store.add(addDisposableListener(video, 'canplaythrough', () => r()));
                })
            ]);

            const canvas = document.createElement('canvas');
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;

            const ctx = canvas.getContext('2d');
            if (!ctx) {
                return undefined;
            }

            // Draw the portion of the video (x, y) with the specified width and height
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

            // Convert the canvas to a Blob (JPEG format), use .95 for quality
            const blob: Blob | null = await new Promise((resolve) => {
                canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.95);
            });
            if (!blob) {
                throw new Error('Failed to create blob from canvas');
            }

            const buf = await blob.bytes();
            return VSBuffer.wrap(buf);
        } catch (error) {
            console.error('Error taking screenshot:', error);
            return undefined;
        } finally {
            store.dispose();
            if (stream) {
                for (const track of stream.getTracks()) {
                    track.stop();
                }
            }
        }
    }

    getBrowserId(): Promise<string | undefined> {
        return Promise.resolve(undefined);
    }

    //#endregion

    //#region Native Handle

    getNativeWindowHandle(_windowId: number) {
        return Promise.resolve(undefined);
    }

    //#endregion

    //#region Toast Notifications

    private readonly activeToasts = this._register(new DisposableSet());

    async showToast(options: IToastOptions, token: CancellationToken): Promise<IToastResult> {
        return showBrowserToast(
            {
                onDidCreateToast: (disposable) => this.activeToasts.add(disposable),
                onDidDisposeToast: (disposable) => this.activeToasts.deleteAndDispose(disposable)
            },
            options,
            token
        );
    }

    private clearToasts(): Promise<void> {
        return asPromise(() => {
            this.activeToasts.clearAndDisposeAll();
        });
    }

    //#endregion
}

registerSingleton(IHostService, BrowserHostService, InstantiationType.Delayed);

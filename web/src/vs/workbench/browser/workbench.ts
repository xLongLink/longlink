/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '@/vs/workbench/browser/style.js';
import { isChrome, isFirefox, isSafari } from '@vswork/core/browser/browser.js';
import { runWhenWindowIdle } from '@vswork/core/browser/dom.js';
import { PixelRatio } from '@vswork/core/browser/pixelRatio.js';
import { setARIAContainer } from '@vswork/ui/base/aria/aria.js';
import { setBaseLayerHoverDelegate } from '@vswork/ui/base/hover/hoverDelegate2.js';
import { setHoverDelegateFactory } from '@vswork/ui/base/hover/hoverDelegateFactory.js';
import { setProgressAccessibilitySignalScheduler } from '@vswork/ui/base/progressbar/progressAccessibilitySignal.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { coalesce } from '@vswork/core/common/arrays.js';
import { RunOnceScheduler, timeout } from '@vswork/core/common/async.js';
import { onUnexpectedError, setUnexpectedErrorHandler } from '@vswork/core/common/errors.js';
import { Emitter, Event, setGlobalLeakWarningThreshold } from '@vswork/core/common/event.js';
import { mark } from '@vswork/core/common/performance.js';
import { isLinux, isMacintosh, isNative, isWeb, isWindows } from '@vswork/core/common/platform.js';
import { FontMeasurements, ISerializedFontInfo } from '@vswork/editor/browser/config/fontMeasurements.js';
import { EditorMarkdownCodeBlockRenderer } from '@vswork/editor/browser/widget/markdownRenderer/browser/editorMarkdownCodeBlockRenderer.js';
import { createBareFontInfoFromRawSettings } from '@vswork/editor/common/config/fontInfoFromSettings.js';
import { AccessibleViewRegistry } from '@vswork/platform/accessibility/browser/accessibleViewRegistry.js';
import { AccessibilityProgressSignalScheduler } from '@vswork/platform/accessibilitySignal/browser/progressAccessibilitySignalScheduler.js';
import {
    IConfigurationChangeEvent,
    IConfigurationService
} from '@vswork/platform/configuration/common/configuration.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IHoverService, WorkbenchHoverDelegate } from '@vswork/platform/hover/browser/hover.js';
import { getSingletonServiceDescriptors } from '@vswork/platform/instantiation/common/extensions.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { InstantiationService } from '@vswork/platform/instantiation/common/instantiationService.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { createUnexpectedErrorHandler, ILogService } from '@vswork/platform/log/common/log.js';
import { IMarkdownRendererService } from '@vswork/platform/markdown/browser/markdownRenderer.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import {
    IStorageService,
    StorageScope,
    StorageTarget,
    WillSaveStateReason
} from '@vswork/platform/storage/common/storage.js';

import { Extensions as WorkbenchExtensions, IWorkbenchContributionsRegistry } from '@/vs/workbench/common/contributions.js';
import { EditorExtensions, IEditorFactoryRegistry } from '@/vs/workbench/common/editor.js';
import { IHostService } from '@/vs/workbench/services/host/browser/host.js';
import {
    IWorkbenchLayoutService,
    Parts,
    Position,
    positionToString
} from '@/vs/workbench/services/layout/browser/layoutService.js';
import { ILifecycleService, LifecyclePhase, WillShutdownEvent } from '@/vs/workbench/services/lifecycle/common/lifecycle.js';
import { NotificationService } from '@/vs/workbench/services/notification/common/notificationService.js';
import { WorkbenchContextKeysHandler } from '@/vs/workbench/browser/contextkeys.js';
import { Layout } from '@/vs/workbench/browser/layout.js';
import { NotificationAccessibleView } from '@/vs/workbench/browser/parts/notifications/notificationAccessibleView.js';
import { NotificationsAlerts } from '@/vs/workbench/browser/parts/notifications/notificationsAlerts.js';
import { NotificationsCenter } from '@/vs/workbench/browser/parts/notifications/notificationsCenter.js';
import { registerNotificationCommands } from '@/vs/workbench/browser/parts/notifications/notificationsCommands.js';
import { NotificationsStatus } from '@/vs/workbench/browser/parts/notifications/notificationsStatus.js';
import { NotificationsToasts } from '@/vs/workbench/browser/parts/notifications/notificationsToasts.js';

export interface IWorkbenchOptions {
    /**
     * Extra classes to be added to the workbench container.
     */
    extraClasses?: string[];

    /**
     * Whether to reset the workbench parts layout on startup.
     */
    resetLayout?: boolean;
}

export class Workbench extends Layout {
    private readonly _onWillShutdown = this._register(new Emitter<WillShutdownEvent>());
    readonly onWillShutdown = this._onWillShutdown.event;

    private readonly _onDidShutdown = this._register(new Emitter<void>());
    readonly onDidShutdown = this._onDidShutdown.event;

    constructor(
        parent: HTMLElement,
        private readonly options: IWorkbenchOptions | undefined,
        private readonly serviceCollection: ServiceCollection,
        logService: ILogService
    ) {
        super(parent, { resetLayout: Boolean(options?.resetLayout) });

        // Perf: measure workbench startup time
        mark('code/willStartWorkbench');

        this.registerErrorHandler(logService);
    }

    private registerErrorHandler(logService: ILogService): void {
        // Increase stack trace limit for better errors stacks
        if (!isFirefox) {
            Error.stackTraceLimit = 100;
        }

        // Listen on unhandled rejection events
        // Note: intentionally not registered as disposable to handle
        //       errors that can occur during shutdown phase.
        mainWindow.addEventListener('unhandledrejection', (event) => {
            // See https://developer.mozilla.org/en-US/docs/Web/API/PromiseRejectionEvent
            onUnexpectedError(event.reason);

            // Prevent the printing of this event to the console
            event.preventDefault();
        });

        // Install handler for unexpected errors
        setUnexpectedErrorHandler(createUnexpectedErrorHandler(logService));
    }

    startup(): IInstantiationService {
        try {
            // Configure emitter leak warning threshold
            this._register(setGlobalLeakWarningThreshold(175));

            // Services
            const instantiationService = this.initServices(this.serviceCollection);

            instantiationService.invokeFunction((accessor) => {
                const lifecycleService = accessor.get(ILifecycleService);
                const storageService = accessor.get(IStorageService);
                const configurationService = accessor.get(IConfigurationService);
                const hostService = accessor.get(IHostService);
                const hoverService = accessor.get(IHoverService);
                const dialogService = accessor.get(IDialogService);
                const notificationService = accessor.get(INotificationService) as NotificationService;
                const markdownRendererService = accessor.get(IMarkdownRendererService);

                // Set code block renderer for markdown rendering
                markdownRendererService.setDefaultCodeBlockRenderer(
                    instantiationService.createInstance(EditorMarkdownCodeBlockRenderer)
                );

                // Default Hover Delegate must be registered before creating any workbench/layout components
                // as these possibly will use the default hover delegate
                setHoverDelegateFactory((placement, enableInstantHover) =>
                    instantiationService.createInstance(
                        WorkbenchHoverDelegate,
                        placement,
                        { instantHover: enableInstantHover },
                        {}
                    )
                );
                setBaseLayerHoverDelegate(hoverService);

                // Layout
                this.initLayout(accessor);

                // Registries
                Registry.as<IWorkbenchContributionsRegistry>(WorkbenchExtensions.Workbench).start(accessor);
                Registry.as<IEditorFactoryRegistry>(EditorExtensions.EditorFactory).start(accessor);

                // Context Keys
                this._register(instantiationService.createInstance(WorkbenchContextKeysHandler));

                // Register Listeners
                this.registerListeners(
                    lifecycleService,
                    storageService,
                    configurationService,
                    hostService,
                    dialogService
                );

                // Render Workbench
                this.renderWorkbench(instantiationService, notificationService, storageService, configurationService);

                // Workbench Layout
                this.createWorkbenchLayout();

                // Layout
                this.layout();

                // Restore
                this.restore(lifecycleService);
            });

            return instantiationService;
        } catch (error) {
            onUnexpectedError(error);

            throw error; // rethrow because this is a critical issue we cannot handle properly here
        }
    }

    private initServices(serviceCollection: ServiceCollection): IInstantiationService {
        // Layout Service
        serviceCollection.set(IWorkbenchLayoutService, this);

        // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
        //
        // NOTE: Please do NOT register services here. Use `registerSingleton()`
        //       from `workbench.common.main.ts` if the service is shared between
        //       desktop and web or `workbench.desktop.main.ts` if the service
        //       is desktop only.
        //
        // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!

        // All Contributed Services
        const contributedServices = getSingletonServiceDescriptors();
        for (const [id, descriptor] of contributedServices) {
            serviceCollection.set(id, descriptor);
        }

        const instantiationService = new InstantiationService(serviceCollection, true);

        // Wrap up
        instantiationService.invokeFunction((accessor) => {
            const lifecycleService = accessor.get(ILifecycleService);

            // TODO@Sandeep debt around cyclic dependencies
            const configurationService = accessor.get(IConfigurationService) as IConfigurationService & {
                acquireInstantiationService?(service: IInstantiationService): void;
            };
            configurationService.acquireInstantiationService?.(instantiationService);

            // Signal to lifecycle that services are set
            lifecycleService.phase = LifecyclePhase.Ready;
        });

        return instantiationService;
    }

    private registerListeners(
        lifecycleService: ILifecycleService,
        storageService: IStorageService,
        configurationService: IConfigurationService,
        hostService: IHostService,
        dialogService: IDialogService
    ): void {
        // Configuration changes
        this._register(
            configurationService.onDidChangeConfiguration((e) => this.updateFontAliasing(e, configurationService))
        );

        // Font Info
        if (isNative) {
            this._register(
                storageService.onWillSaveState((e) => {
                    if (e.reason === WillSaveStateReason.SHUTDOWN) {
                        this.storeFontInfo(storageService);
                    }
                })
            );
        } else {
            this._register(lifecycleService.onWillShutdown(() => this.storeFontInfo(storageService)));
        }

        // Lifecycle
        this._register(lifecycleService.onWillShutdown((event) => this._onWillShutdown.fire(event)));
        this._register(
            lifecycleService.onDidShutdown(() => {
                this._onDidShutdown.fire();
                this.dispose();
            })
        );

        // In some environments we do not get enough time to persist state on shutdown.
        // In other cases, VSCode might crash, so we periodically save state to reduce
        // the chance of loosing any state.
        // The window loosing focus is a good indication that the user has stopped working
        // in that window so we pick that at a time to collect state.
        this._register(
            hostService.onDidChangeFocus((focus) => {
                if (!focus) {
                    storageService.flush()?.catch(onUnexpectedError);
                }
            })
        );

        // Dialogs showing/hiding
        this._register(dialogService.onWillShowDialog(() => this.mainContainer.classList.add('modal-dialog-visible')));
        this._register(
            dialogService.onDidShowDialog(() => this.mainContainer.classList.remove('modal-dialog-visible'))
        );
    }

    private fontAliasing: 'default' | 'antialiased' | 'none' | 'auto' | undefined;
    private updateFontAliasing(e: IConfigurationChangeEvent | undefined, configurationService: IConfigurationService) {
        if (!isMacintosh) {
            return; // macOS only
        }

        if (e && !e.affectsConfiguration('workbench.fontAliasing')) {
            return;
        }

        const aliasing = configurationService.getValue<'default' | 'antialiased' | 'none' | 'auto'>(
            'workbench.fontAliasing'
        );
        if (this.fontAliasing === aliasing) {
            return;
        }

        this.fontAliasing = aliasing;

        // Remove all
        const fontAliasingValues: (typeof aliasing)[] = ['antialiased', 'none', 'auto'];
        this.mainContainer.classList.remove(...fontAliasingValues.map((value) => `monaco-font-aliasing-${value}`));

        // Add specific
        if (fontAliasingValues.some((option) => option === aliasing)) {
            this.mainContainer.classList.add(`monaco-font-aliasing-${aliasing}`);
        }
    }

    private restoreFontInfo(storageService: IStorageService, configurationService: IConfigurationService): void {
        try {
            const storedFontInfo = storageService.getObject<ISerializedFontInfo[]>(
                'editorFontInfo',
                StorageScope.APPLICATION
            );
            if (Array.isArray(storedFontInfo)) {
                FontMeasurements.restoreFontInfo(mainWindow, storedFontInfo);
            }
        } catch {
            /* ignore invalid font measurements */
        }

        FontMeasurements.readFontInfo(
            mainWindow,
            createBareFontInfoFromRawSettings(
                configurationService.getValue('editor'),
                PixelRatio.getInstance(mainWindow).value
            )
        );
    }

    private storeFontInfo(storageService: IStorageService): void {
        const serializedFontInfo = FontMeasurements.serializeFontInfo(mainWindow);
        if (serializedFontInfo) {
            storageService.store(
                'editorFontInfo',
                JSON.stringify(serializedFontInfo),
                StorageScope.APPLICATION,
                StorageTarget.MACHINE
            );
        }
    }

    private renderWorkbench(
        instantiationService: IInstantiationService,
        notificationService: NotificationService,
        storageService: IStorageService,
        configurationService: IConfigurationService
    ): void {
        // ARIA & Signals
        setARIAContainer(this.mainContainer);
        setProgressAccessibilitySignalScheduler((msDelayTime: number, msLoopTime?: number) =>
            instantiationService.createInstance(AccessibilityProgressSignalScheduler, msDelayTime, msLoopTime)
        );

        // State specific classes
        const platformClass = isWindows ? 'windows' : isLinux ? 'linux' : 'mac';
        const workbenchClasses = coalesce([
            'monaco-workbench',
            platformClass,
            isWeb ? 'web' : undefined,
            isChrome ? 'chromium' : isFirefox ? 'firefox' : isSafari ? 'safari' : undefined,
            ...this.getLayoutClasses(),
            ...(this.options?.extraClasses ? this.options.extraClasses : [])
        ]);

        this.mainContainer.classList.add(...workbenchClasses);

        // Apply font aliasing
        this.updateFontAliasing(undefined, configurationService);

        // Warm up font cache information before building up too many dom elements
        this.restoreFontInfo(storageService, configurationService);

        // Create Parts
        for (const { id, role, classes, options } of [
            { id: Parts.TITLEBAR_PART, role: 'none', classes: ['titlebar'] },
            { id: Parts.BANNER_PART, role: 'banner', classes: ['banner'] },
            {
                id: Parts.ACTIVITYBAR_PART,
                role: 'none',
                classes: ['activitybar', this.getSideBarPosition() === Position.LEFT ? 'left' : 'right']
            }, // Use role 'none' for some parts to make screen readers less chatty #114892
            {
                id: Parts.SIDEBAR_PART,
                role: 'none',
                classes: ['sidebar', this.getSideBarPosition() === Position.LEFT ? 'left' : 'right']
            },
            // A chat part only where a feature registered one as the window started
            {
                id: Parts.EDITOR_PART,
                role: 'main',
                classes: ['editor'],
                options: { restorePreviousState: this.willRestoreEditors() }
            },
            {
                id: Parts.PANEL_PART,
                role: 'none',
                classes: ['panel', 'basepanel', positionToString(this.getPanelPosition())]
            },
            {
                id: Parts.AUXILIARYBAR_PART,
                role: 'none',
                classes: ['auxiliarybar', 'basepanel', this.getSideBarPosition() === Position.LEFT ? 'right' : 'left']
            },
            { id: Parts.STATUSBAR_PART, role: 'status', classes: ['statusbar'] }
        ]) {
            const partContainer = this.createPart(id, role, classes);

            mark(`code/willCreatePart/${id}`);
            this.getPart(id).create(partContainer, options);
            mark(`code/didCreatePart/${id}`);
        }

        // Notification Handlers
        this.createNotificationsHandlers(instantiationService, notificationService);

        // Add Workbench to DOM
        this.parent.appendChild(this.mainContainer);
    }

    private createPart(id: string, role: string, classes: string[]): HTMLElement {
        const part = document.createElement(
            role === 'status' ? 'footer' /* Use footer element for status bar #98376 */ : 'div'
        );
        part.classList.add('part', ...classes);
        part.id = id;
        part.setAttribute('role', role);
        if (role === 'status') {
            part.setAttribute('aria-live', 'off');
        }

        return part;
    }

    private createNotificationsHandlers(
        instantiationService: IInstantiationService,
        notificationService: NotificationService
    ): void {
        // Instantiate Notification components
        const notificationsCenter = this._register(
            instantiationService.createInstance(NotificationsCenter, this.mainContainer, notificationService.model)
        );
        const notificationsToasts = this._register(
            instantiationService.createInstance(NotificationsToasts, this.mainContainer, notificationService.model)
        );
        this._register(instantiationService.createInstance(NotificationsAlerts, notificationService.model));
        const notificationsStatus = instantiationService.createInstance(NotificationsStatus, notificationService.model);

        // Visibility
        this._register(
            notificationsCenter.onDidChangeVisibility(() => {
                notificationsStatus.update(notificationsCenter.isVisible, notificationsToasts.isVisible);
                notificationsToasts.update(notificationsCenter.isVisible);
            })
        );

        this._register(
            notificationsToasts.onDidChangeVisibility(() => {
                notificationsStatus.update(notificationsCenter.isVisible, notificationsToasts.isVisible);
            })
        );

        // Register Commands
        this._register(
            registerNotificationCommands(notificationsCenter, notificationsToasts, notificationService.model)
        );

        // Register notification accessible view
        AccessibleViewRegistry.register(new NotificationAccessibleView());

        // Register with Layout
        this.registerNotifications({
            onDidChangeNotificationsVisibility: Event.map(
                Event.any(notificationsToasts.onDidChangeVisibility, notificationsCenter.onDidChangeVisibility),
                () => notificationsToasts.isVisible || notificationsCenter.isVisible
            )
        });
    }

    private restore(lifecycleService: ILifecycleService): void {
        // Ask each part to restore
        try {
            this.restoreParts();
        } catch (error) {
            onUnexpectedError(error);
        }

        // Transition into restored phase after layout has restored
        // but do not wait indefinitely on this to account for slow
        // editors restoring. Since the workbench is fully functional
        // even when the visible editors have not resolved, we still
        // want contributions on the `Restored` phase to work before
        // slow editors have resolved. But we also do not want fast
        // editors to resolve slow when too many contributions get
        // instantiated, so we find a middle ground solution via
        // `Promise.race`
        this.whenReady
            .finally(() =>
                Promise.race([this.whenRestored, timeout(2000)]).finally(() => {
                    // Update perf marks only when the layout is fully
                    // restored. We want the time it takes to restore
                    // editors to be included in these numbers

                    function markDidStartWorkbench() {
                        mark('code/didStartWorkbench');
                        performance.measure(
                            'perf: workbench create & restore',
                            'code/didLoadWorkbenchMain',
                            'code/didStartWorkbench'
                        );
                    }

                    if (this.isRestored()) {
                        markDidStartWorkbench();
                    } else {
                        this.whenRestored.finally(() => markDidStartWorkbench()).catch(onUnexpectedError);
                    }

                    // Set lifecycle phase to `Restored`
                    lifecycleService.phase = LifecyclePhase.Restored;

                    // Set lifecycle phase to `Eventually` after a short delay and when idle (min 2.5sec, max 5sec)
                    const eventuallyPhaseScheduler = this._register(
                        new RunOnceScheduler(() => {
                            this._register(
                                runWhenWindowIdle(
                                    mainWindow,
                                    () => (lifecycleService.phase = LifecyclePhase.Eventually),
                                    2500
                                )
                            );
                        }, 2500)
                    );
                    eventuallyPhaseScheduler.schedule();
                })
            )
            .catch(onUnexpectedError);
    }
}

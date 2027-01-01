/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import '@/vs/workbench/browser/parts/titlebar/media/menubarControl.css';
import { isFullscreen, onDidChangeFullscreen } from '@vswork/core/browser/browser.js';
import { BrowserFeatures } from '@vswork/core/browser/canIUse.js';
import { addDisposableListener, Dimension, EventType } from '@vswork/core/browser/dom.js';
import { HorizontalDirection, IMenuDirection, VerticalDirection } from '@vswork/ui/base/menu/menu.js';
import { IMenuBarOptions, MenuBar } from '@vswork/ui/base/menu/menubar.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import {
    Action,
    ActionRunner,
    IAction,
    IActionRunner,
    Separator,
    SubmenuAction,
    toAction,
    WorkbenchActionExecutedClassification,
    WorkbenchActionExecutedEvent
} from '@vswork/core/common/actions.js';
import { asPromise, RunOnceScheduler } from '@vswork/core/common/async.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { mnemonicMenuLabel, unmnemonicLabel } from '@vswork/core/common/labels.js';
import { Disposable, DisposableStore } from '@vswork/core/common/lifecycle.js';
import { isIOS, isMacintosh, isNative, isWeb } from '@vswork/core/common/platform.js';
import { truncateMiddle } from '@vswork/core/common/strings.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { IAccessibilityService } from '@vswork/platform/accessibility/common/accessibility.js';
import { isICommandActionToggleInfo } from '@vswork/platform/action/common/action.js';
import { getFlatContextMenuActions } from '@vswork/platform/actions/browser/menuEntryActionViewItem.js';
import {
    Action2,
    IMenu,
    IMenuService,
    MenuId,
    MenuItemAction,
    registerAction2,
    SubmenuItemAction
} from '@vswork/platform/actions/common/actions.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import {
    IConfigurationChangeEvent,
    IConfigurationService
} from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IsWebContext } from '@vswork/platform/contextkey/common/contextkeys.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { ILabelService, Verbosity } from '@vswork/platform/label/common/label.js';
import { INotificationService, Severity } from '@vswork/platform/notification/common/notification.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { defaultMenuStyles } from '@vswork/platform/theme/browser/defaultStyles.js';
import { IUpdateService, StateType } from '@vswork/platform/update/common/update.js';
import {
    getMenuBarVisibility,
    hasNativeMenu,
    IWindowOpenable,
    MenuBarVisibility,
    MenuSettings
} from '@vswork/platform/window/common/window.js';
import {
    IRecent,
    IRecentlyOpened,
    isRecentFolder,
    isRecentWorkspace,
    IWorkspacesService
} from '@vswork/platform/workspaces/common/workspaces.js';

import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { IHostService } from '@/vs/workbench/services/host/browser/host.js';
import { ActivityBarPosition, isCompactMenuInTitlebar } from '@/vs/workbench/services/layout/browser/layoutService.js';
import { IPreferencesService } from '@/vs/workbench/services/preferences/common/preferences.js';
import { OpenRecentAction } from '@/vs/workbench/browser/actions/windowActions.js';

export type IOpenRecentAction = IAction & { uri: URI; remoteAuthority?: string };

export abstract class MenubarControl extends Disposable {
    protected keys = [
        MenuSettings.MenuBarVisibility,
        'window.enableMenuBarMnemonics',
        'window.customMenuBarAltFocus',
        'workbench.sideBar.location',
        'workbench.activityBar.location',
        'window.nativeTabs'
    ];

    protected mainMenu: IMenu;
    protected menus: { [index: string]: IMenu | undefined } = {};

    protected topLevelTitles: { [menu: string]: string } = {};

    protected readonly mainMenuDisposables: DisposableStore;

    protected recentlyOpened: IRecentlyOpened = { files: [], workspaces: [] };

    protected menuUpdater: RunOnceScheduler;

    protected static readonly MAX_MENU_RECENT_ENTRIES = 10;
    protected static readonly MAX_MENU_RECENT_LABEL_LENGTH = 120;

    constructor(
        protected readonly menuService: IMenuService,
        protected readonly workspacesService: IWorkspacesService,
        protected readonly contextKeyService: IContextKeyService,
        protected readonly keybindingService: IKeybindingService,
        protected readonly configurationService: IConfigurationService,
        protected readonly labelService: ILabelService,
        protected readonly updateService: IUpdateService,
        protected readonly storageService: IStorageService,
        protected readonly notificationService: INotificationService,
        protected readonly preferencesService: IPreferencesService,
        protected readonly environmentService: IWorkbenchEnvironmentService,
        protected readonly accessibilityService: IAccessibilityService,
        protected readonly hostService: IHostService,
        protected readonly commandService: ICommandService
    ) {
        super();

        this.mainMenu = this._register(this.menuService.createMenu(MenuId.MenubarMainMenu, this.contextKeyService));
        this.mainMenuDisposables = this._register(new DisposableStore());

        this.setupMainMenu();

        this.menuUpdater = this._register(new RunOnceScheduler(() => this.doUpdateMenubar(false), 200));

        this.notifyUserOfCustomMenubarAccessibility();
    }

    protected abstract doUpdateMenubar(firstTime: boolean): void;

    protected registerListeners(): void {
        // Listen for window focus changes
        this._register(this.hostService.onDidChangeFocus((e) => this.onDidChangeWindowFocus(e)));

        // Update when config changes
        this._register(this.configurationService.onDidChangeConfiguration((e) => this.onConfigurationUpdated(e)));

        // Listen to update service
        this._register(this.updateService.onStateChange(() => this.onUpdateStateChange()));

        // Listen for changes in recently opened menu
        this._register(
            this.workspacesService.onDidChangeRecentlyOpened(() => {
                this.onDidChangeRecentlyOpened();
            })
        );

        // Listen to keybindings change
        this._register(this.keybindingService.onDidUpdateKeybindings(() => this.updateMenubar()));

        // Update recent menu items on formatter registration
        this._register(
            this.labelService.onDidChangeFormatters(() => {
                this.onDidChangeRecentlyOpened();
            })
        );

        // Listen for changes on the main menu
        this._register(
            this.mainMenu.onDidChange(() => {
                this.setupMainMenu();
                this.doUpdateMenubar(true);
            })
        );
    }

    protected setupMainMenu(): void {
        this.mainMenuDisposables.clear();
        this.menus = {};
        this.topLevelTitles = {};

        const [, mainMenuActions] = this.mainMenu.getActions()[0];
        for (const mainMenuAction of mainMenuActions) {
            if (mainMenuAction instanceof SubmenuItemAction && typeof mainMenuAction.item.title !== 'string') {
                this.menus[mainMenuAction.item.title.original] = this.mainMenuDisposables.add(
                    this.menuService.createMenu(mainMenuAction.item.submenu, this.contextKeyService, {
                        emitEventsForSubmenuChanges: true
                    })
                );
                this.topLevelTitles[mainMenuAction.item.title.original] =
                    mainMenuAction.item.title.mnemonicTitle ?? mainMenuAction.item.title.value;
            }
        }
    }

    protected updateMenubar(): void {
        this.menuUpdater.schedule();
    }

    protected calculateActionLabel(action: { id: string; label: string }): string {
        const label = action.label;
        switch (action.id) {
            default:
                break;
        }

        return label;
    }

    protected onUpdateStateChange(): void {
        this.updateMenubar();
    }

    protected onUpdateKeybindings(): void {
        this.updateMenubar();
    }

    protected getOpenRecentActions(): (Separator | IOpenRecentAction)[] {
        if (!this.recentlyOpened) {
            return [];
        }

        const { workspaces, files } = this.recentlyOpened;

        const result = [];

        if (workspaces.length > 0) {
            for (let i = 0; i < MenubarControl.MAX_MENU_RECENT_ENTRIES && i < workspaces.length; i++) {
                result.push(this.createOpenRecentMenuAction(workspaces[i]));
            }

            result.push(new Separator());
        }

        if (files.length > 0) {
            for (let i = 0; i < MenubarControl.MAX_MENU_RECENT_ENTRIES && i < files.length; i++) {
                result.push(this.createOpenRecentMenuAction(files[i]));
            }

            result.push(new Separator());
        }

        return result;
    }

    protected onDidChangeWindowFocus(hasFocus: boolean): void {
        // When we regain focus, update the recent menu items
        if (hasFocus) {
            this.onDidChangeRecentlyOpened();
        }
    }

    private onConfigurationUpdated(event: IConfigurationChangeEvent): void {
        if (this.keys.some((key) => event.affectsConfiguration(key))) {
            this.updateMenubar();
        }

        if (event.affectsConfiguration('editor.accessibilitySupport')) {
            this.notifyUserOfCustomMenubarAccessibility();
        }

        // Since we try not update when hidden, we should
        // try to update the recently opened list on visibility changes
        if (event.affectsConfiguration(MenuSettings.MenuBarVisibility)) {
            this.onDidChangeRecentlyOpened();
        }
    }

    protected get menubarHidden(): boolean {
        return isMacintosh && isNative ? false : getMenuBarVisibility(this.configurationService) === 'hidden';
    }

    protected onDidChangeRecentlyOpened(): void {
        // Do not update recently opened when the menubar is hidden #108712
        if (!this.menubarHidden) {
            this.workspacesService
                .getRecentlyOpened()
                .then((recentlyOpened) => {
                    this.recentlyOpened = recentlyOpened;
                    this.updateMenubar();
                })
                .catch(onUnexpectedError);
        }
    }

    private createOpenRecentMenuAction(recent: IRecent): IOpenRecentAction {
        let label: string;
        let uri: URI;
        let commandId: string;
        let openable: IWindowOpenable;
        const remoteAuthority = recent.remoteAuthority;

        if (isRecentFolder(recent)) {
            uri = recent.folderUri;
            label = recent.label || this.labelService.getWorkspaceLabel(uri, { verbose: Verbosity.LONG });
            commandId = 'openRecentFolder';
            openable = { folderUri: uri };
        } else if (isRecentWorkspace(recent)) {
            uri = recent.workspace.configPath;
            label = recent.label || this.labelService.getWorkspaceLabel(recent.workspace, { verbose: Verbosity.LONG });
            commandId = 'openRecentWorkspace';
            openable = { workspaceUri: uri };
        } else {
            uri = recent.fileUri;
            label = recent.label || this.labelService.getUriLabel(uri, { appendWorkspaceSuffix: true });
            commandId = 'openRecentFile';
            openable = { fileUri: uri };
        }

        const ret = toAction({
            id: commandId,
            label: unmnemonicLabel(truncateMiddle(label, MenubarControl.MAX_MENU_RECENT_LABEL_LENGTH)),
            run: (browserEvent: KeyboardEvent) => {
                const openInNewWindow =
                    browserEvent &&
                    ((!isMacintosh && (browserEvent.ctrlKey || browserEvent.shiftKey)) ||
                        (isMacintosh && (browserEvent.metaKey || browserEvent.altKey)));

                return this.hostService.openWindow([openable], {
                    forceNewWindow: !!openInNewWindow,
                    remoteAuthority: remoteAuthority || null // local window if remoteAuthority is not set or can not be deducted from the openable
                });
            }
        });

        return Object.assign(ret, { uri, remoteAuthority });
    }

    private notifyUserOfCustomMenubarAccessibility(): void {
        if (isWeb || isMacintosh) {
            return;
        }

        const hasBeenNotified = this.storageService.getBoolean(
            'menubar/accessibleMenubarNotified',
            StorageScope.APPLICATION,
            false
        );
        const usingCustomMenubar = !hasNativeMenu(this.configurationService);

        if (hasBeenNotified || usingCustomMenubar || !this.accessibilityService.isScreenReaderOptimized()) {
            return;
        }

        const message = localize(
            'menubar.customTitlebarAccessibilityNotification',
            'Accessibility support is enabled for you. For the most accessible experience, we recommend the custom menu style.'
        );
        this.notificationService.prompt(Severity.Info, message, [
            {
                label: localize('goToSetting', 'Open Settings'),
                run: () => {
                    return this.preferencesService.openUserSettings({ query: MenuSettings.MenuStyle });
                }
            }
        ]);

        this.storageService.store(
            'menubar/accessibleMenubarNotified',
            true,
            StorageScope.APPLICATION,
            StorageTarget.USER
        );
    }
}

// This is a bit complex due to the issue https://github.com/microsoft/vscode/issues/205836
let focusMenuBarEmitter: Emitter<void> | undefined = undefined;
function enableFocusMenuBarAction(): Emitter<void> {
    if (!focusMenuBarEmitter) {
        focusMenuBarEmitter = new Emitter<void>();

        registerAction2(
            class extends Action2 {
                constructor() {
                    super({
                        id: `workbench.actions.menubar.focus`,
                        title: localize2('focusMenu', 'Focus Application Menu'),
                        keybinding: {
                            primary: KeyMod.Alt | KeyCode.F10,
                            weight: KeybindingWeight.WorkbenchContrib,
                            when: IsWebContext
                        },
                        f1: true
                    });
                }

                run(): Promise<void> {
                    return asPromise(() => {
                        focusMenuBarEmitter?.fire();
                    });
                }
            }
        );
    }

    return focusMenuBarEmitter;
}

export class CustomMenubarControl extends MenubarControl {
    private menubar: MenuBar | undefined;
    private container: HTMLElement | undefined;
    private alwaysOnMnemonics: boolean = false;
    private focusInsideMenubar: boolean = false;
    private pendingFirstTimeUpdate: boolean = false;
    private visible: boolean = true;
    private actionRunner: IActionRunner;
    private readonly webNavigationMenu = this._register(
        this.menuService.createMenu(MenuId.MenubarHomeMenu, this.contextKeyService)
    );

    private readonly _onVisibilityChange: Emitter<boolean>;
    private readonly _onFocusStateChange: Emitter<boolean>;

    constructor(
        @IMenuService menuService: IMenuService,
        @IWorkspacesService workspacesService: IWorkspacesService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IKeybindingService keybindingService: IKeybindingService,
        @IConfigurationService configurationService: IConfigurationService,
        @ILabelService labelService: ILabelService,
        @IUpdateService updateService: IUpdateService,
        @IStorageService storageService: IStorageService,
        @INotificationService notificationService: INotificationService,
        @IPreferencesService preferencesService: IPreferencesService,
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService,
        @IAccessibilityService accessibilityService: IAccessibilityService,
        @ITelemetryService private readonly telemetryService: ITelemetryService,
        @IHostService hostService: IHostService,
        @ICommandService commandService: ICommandService
    ) {
        super(
            menuService,
            workspacesService,
            contextKeyService,
            keybindingService,
            configurationService,
            labelService,
            updateService,
            storageService,
            notificationService,
            preferencesService,
            environmentService,
            accessibilityService,
            hostService,
            commandService
        );

        this._onVisibilityChange = this._register(new Emitter<boolean>());
        this._onFocusStateChange = this._register(new Emitter<boolean>());

        this.actionRunner = this._register(new ActionRunner());
        this._register(
            this.actionRunner.onDidRun((e) => {
                this.telemetryService.publicLog2<WorkbenchActionExecutedEvent, WorkbenchActionExecutedClassification>(
                    'workbenchActionExecuted',
                    { id: e.action.id, from: 'menu' }
                );
            })
        );

        this.workspacesService
            .getRecentlyOpened()
            .then((recentlyOpened) => {
                this.recentlyOpened = recentlyOpened;
            })
            .catch(onUnexpectedError);

        this.registerListeners();
    }

    protected doUpdateMenubar(firstTime: boolean): void {
        if (!this.focusInsideMenubar) {
            this.setupCustomMenubar(firstTime);
        }

        if (firstTime) {
            this.pendingFirstTimeUpdate = true;
        }
    }

    private getUpdateAction(): IAction | null {
        const state = this.updateService.state;

        switch (state.type) {
            case StateType.Idle:
                return toAction({
                    id: 'update.check',
                    label: localize(
                        { key: 'checkForUpdates', comment: ['&& denotes a mnemonic'] },
                        'Check for &&Updates...'
                    ),
                    enabled: true,
                    run: () => this.updateService.checkForUpdates(true)
                });

            case StateType.CheckingForUpdates:
                return toAction({
                    id: 'update.checking',
                    label: localize('checkingForUpdates', 'Checking for Updates...'),
                    enabled: false,
                    run: () => {}
                });

            case StateType.AvailableForDownload:
                return toAction({
                    id: 'update.downloadNow',
                    label: localize({ key: 'download now', comment: ['&& denotes a mnemonic'] }, 'D&&ownload Update'),
                    enabled: true,
                    run: () => this.updateService.downloadUpdate(true)
                });

            case StateType.Downloading:
            case StateType.Overwriting:
                return toAction({
                    id: 'update.downloading',
                    label: localize('DownloadingUpdate', 'Downloading Update...'),
                    enabled: false,
                    run: () => {}
                });

            case StateType.Downloaded:
                return isMacintosh
                    ? null
                    : toAction({
                          id: 'update.install',
                          label: localize(
                              { key: 'installUpdate...', comment: ['&& denotes a mnemonic'] },
                              'Install &&Update...'
                          ),
                          enabled: true,
                          run: () => this.updateService.applyUpdate()
                      });

            case StateType.Updating:
                return toAction({
                    id: 'update.updating',
                    label: localize('installingUpdate', 'Installing Update...'),
                    enabled: false,
                    run: () => {}
                });

            case StateType.Cancelling:
                return toAction({
                    id: 'update.cancelling',
                    label: localize('cancellingUpdate', 'Cancelling Update...'),
                    enabled: false,
                    run: () => {}
                });

            case StateType.Ready:
                return toAction({
                    id: 'update.restart',
                    label: localize(
                        { key: 'restartToUpdate', comment: ['&& denotes a mnemonic'] },
                        'Restart to &&Update'
                    ),
                    enabled: true,
                    run: () => this.updateService.quitAndInstall()
                });

            default:
                return null;
        }
    }

    protected get currentMenubarVisibility(): MenuBarVisibility {
        return getMenuBarVisibility(this.configurationService);
    }

    protected override get menubarHidden(): boolean {
        return this.currentMenubarVisibility === 'hidden';
    }

    private get currentDisableMenuBarAltFocus(): boolean {
        const settingValue = this.configurationService.getValue<boolean>('window.customMenuBarAltFocus');

        let disableMenuBarAltBehavior = false;
        if (typeof settingValue === 'boolean') {
            disableMenuBarAltBehavior = !settingValue;
        }

        return disableMenuBarAltBehavior;
    }

    private insertActionsBefore(nextAction: IAction, target: IAction[]): void {
        switch (nextAction.id) {
            case OpenRecentAction.ID:
                target.push(...this.getOpenRecentActions());
                break;

            case 'workbench.action.showAboutDialog':
                if (!isMacintosh && !isWeb) {
                    const updateAction = this.getUpdateAction();
                    if (updateAction) {
                        updateAction.label = mnemonicMenuLabel(updateAction.label);
                        target.push(updateAction);
                        target.push(new Separator());
                    }
                }

                break;

            default:
                break;
        }
    }

    private get currentEnableMenuBarMnemonics(): boolean {
        let enableMenuBarMnemonics = this.configurationService.getValue<boolean>('window.enableMenuBarMnemonics');
        if (typeof enableMenuBarMnemonics !== 'boolean') {
            enableMenuBarMnemonics = true;
        }

        return enableMenuBarMnemonics && (!isWeb || isFullscreen(mainWindow));
    }

    /** The direction the compact menu opens in, or `undefined` for a menu bar that is not compact. */
    protected get currentCompactMenuMode(): IMenuDirection | undefined {
        if (this.currentMenubarVisibility !== 'compact') {
            return undefined;
        }

        // Menu bar lives in the title bar when the activity bar is at the top, bottom or hidden
        if (isCompactMenuInTitlebar(this.configurationService)) {
            return { horizontal: HorizontalDirection.Right, vertical: VerticalDirection.Below };
        }

        // Otherwise menu bar lives in activity bar and should flow based on its location
        const currentSidebarLocation = this.configurationService.getValue<string>('workbench.sideBar.location');
        const horizontalDirection =
            currentSidebarLocation === 'right' ? HorizontalDirection.Left : HorizontalDirection.Right;

        const activityBarLocation = this.configurationService.getValue<string>('workbench.activityBar.location');
        const verticalDirection =
            activityBarLocation === ActivityBarPosition.BOTTOM ? VerticalDirection.Above : VerticalDirection.Below;

        return { horizontal: horizontalDirection, vertical: verticalDirection };
    }

    private onDidVisibilityChange(visible: boolean): void {
        this.visible = visible;
        this.onDidChangeRecentlyOpened();
        this._onVisibilityChange.fire(visible);
    }

    private toActionsArray(menu: IMenu): IAction[] {
        return getFlatContextMenuActions(menu.getActions({ shouldForwardArgs: true }));
    }

    private readonly reinstallDisposables = this._register(new DisposableStore());
    private readonly updateActionsDisposables = this._register(new DisposableStore());
    private setupCustomMenubar(firstTime: boolean): void {
        // If there is no container, we cannot setup the menubar
        if (!this.container) {
            return;
        }

        if (firstTime) {
            // Reset and create new menubar
            if (this.menubar) {
                this.reinstallDisposables.clear();
            }

            this.menubar = this.reinstallDisposables.add(
                new MenuBar(this.container, this.getMenuBarOptions(), defaultMenuStyles)
            );

            this.accessibilityService
                .alwaysUnderlineAccessKeys()
                .then((val) => {
                    this.alwaysOnMnemonics = val;
                    this.menubar?.update(this.getMenuBarOptions());
                })
                .catch(onUnexpectedError);

            this.reinstallDisposables.add(
                this.menubar.onFocusStateChange((focused) => {
                    this._onFocusStateChange.fire(focused);

                    // When the menubar loses focus, update it to clear any pending updates
                    if (!focused) {
                        if (this.pendingFirstTimeUpdate) {
                            this.setupCustomMenubar(true);
                            this.pendingFirstTimeUpdate = false;
                        } else {
                            this.updateMenubar();
                        }

                        this.focusInsideMenubar = false;
                    }
                })
            );

            this.reinstallDisposables.add(this.menubar.onVisibilityChange((e) => this.onDidVisibilityChange(e)));

            // Before we focus the menubar, stop updates to it so that focus-related context keys will work
            this.reinstallDisposables.add(
                addDisposableListener(this.container, EventType.FOCUS_IN, () => {
                    this.focusInsideMenubar = true;
                })
            );

            this.reinstallDisposables.add(
                addDisposableListener(this.container, EventType.FOCUS_OUT, () => {
                    this.focusInsideMenubar = false;
                })
            );

            // Fire visibility change for the first install if menu is shown
            if (this.menubar.isVisible) {
                this.onDidVisibilityChange(true);
            }
        } else {
            this.menubar?.update(this.getMenuBarOptions());
        }

        // Update the menu actions
        const updateActions = (
            menuActions: readonly IAction[],
            target: IAction[],
            topLevelTitle: string,
            store: DisposableStore
        ) => {
            target.splice(0);

            for (const menuItem of menuActions) {
                this.insertActionsBefore(menuItem, target);

                if (menuItem instanceof Separator) {
                    target.push(menuItem);
                } else if (menuItem instanceof SubmenuItemAction || menuItem instanceof MenuItemAction) {
                    // use mnemonicTitle whenever possible
                    let title =
                        typeof menuItem.item.title === 'string'
                            ? menuItem.item.title
                            : (menuItem.item.title.mnemonicTitle ?? menuItem.item.title.value);

                    if (menuItem instanceof SubmenuItemAction) {
                        const submenuActions: SubmenuAction[] = [];
                        updateActions(menuItem.actions, submenuActions, topLevelTitle, store);

                        if (submenuActions.length > 0) {
                            target.push(new SubmenuAction(menuItem.id, mnemonicMenuLabel(title), submenuActions));
                        }
                    } else {
                        if (isICommandActionToggleInfo(menuItem.item.toggled)) {
                            title = menuItem.item.toggled.mnemonicTitle ?? menuItem.item.toggled.title ?? title;
                        }

                        const newAction = store.add(
                            new Action(menuItem.id, mnemonicMenuLabel(title), menuItem.class, menuItem.enabled, () =>
                                this.commandService.executeCommand(menuItem.id)
                            )
                        );
                        newAction.tooltip = menuItem.tooltip;
                        newAction.checked = menuItem.checked;
                        target.push(newAction);
                    }
                }
            }

            // Append web navigation menu items to the file menu when not compact
            if (topLevelTitle === 'File' && this.currentCompactMenuMode === undefined) {
                const webActions = this.getWebNavigationActions();
                if (webActions.length) {
                    target.push(...webActions);
                }
            }
        };

        for (const title of Object.keys(this.topLevelTitles)) {
            const menu = this.menus[title];
            if (firstTime && menu) {
                const menuChangedDisposable = this.reinstallDisposables.add(new DisposableStore());
                this.reinstallDisposables.add(
                    menu.onDidChange(() => {
                        if (!this.focusInsideMenubar) {
                            const actions: IAction[] = [];
                            menuChangedDisposable.clear();
                            updateActions(this.toActionsArray(menu), actions, title, menuChangedDisposable);
                            this.menubar?.updateMenu({ actions, label: mnemonicMenuLabel(this.topLevelTitles[title]) });
                        }
                    })
                );

                // For the file menu, we need to update if the web nav menu updates as well
                if (menu === this.menus.File) {
                    const webMenuChangedDisposable = this.reinstallDisposables.add(new DisposableStore());
                    this.reinstallDisposables.add(
                        this.webNavigationMenu.onDidChange(() => {
                            if (!this.focusInsideMenubar) {
                                const actions: IAction[] = [];
                                webMenuChangedDisposable.clear();
                                updateActions(this.toActionsArray(menu), actions, title, webMenuChangedDisposable);
                                this.menubar?.updateMenu({
                                    actions,
                                    label: mnemonicMenuLabel(this.topLevelTitles[title])
                                });
                            }
                        })
                    );
                }
            }

            const actions: IAction[] = [];
            if (menu) {
                this.updateActionsDisposables.clear();
                updateActions(this.toActionsArray(menu), actions, title, this.updateActionsDisposables);
            }

            if (this.menubar) {
                if (!firstTime) {
                    this.menubar.updateMenu({ actions, label: mnemonicMenuLabel(this.topLevelTitles[title]) });
                } else {
                    this.menubar.push({ actions, label: mnemonicMenuLabel(this.topLevelTitles[title]) });
                }
            }
        }
    }

    private getWebNavigationActions(): IAction[] {
        if (!isWeb) {
            return []; // only for web
        }

        const webNavigationActions = [];
        for (const groups of this.webNavigationMenu.getActions()) {
            const [, actions] = groups;
            for (const action of actions) {
                if (action instanceof MenuItemAction) {
                    const title =
                        typeof action.item.title === 'string'
                            ? action.item.title
                            : (action.item.title.mnemonicTitle ?? action.item.title.value);
                    webNavigationActions.push(
                        toAction({
                            id: action.id,
                            label: mnemonicMenuLabel(title),
                            class: action.class,
                            enabled: action.enabled,
                            run: (event?: unknown) =>
                                asPromise(() => {
                                    this.commandService.executeCommand(action.id, event)?.catch(onUnexpectedError);
                                })
                        })
                    );
                }
            }

            webNavigationActions.push(new Separator());
        }

        if (webNavigationActions.length) {
            webNavigationActions.pop();
        }

        return webNavigationActions;
    }

    private getMenuBarOptions(): IMenuBarOptions {
        return {
            enableMnemonics: this.currentEnableMenuBarMnemonics,
            disableAltFocus: this.currentDisableMenuBarAltFocus,
            visibility: this.currentMenubarVisibility,
            actionRunner: this.actionRunner,
            getKeybinding: (action) => this.keybindingService.lookupKeybinding(action.id),
            alwaysOnMnemonics: this.alwaysOnMnemonics,
            compactMode: this.currentCompactMenuMode,
            getCompactMenuActions: () => {
                if (!isWeb) {
                    return []; // only for web
                }

                return this.getWebNavigationActions();
            }
        };
    }

    protected override onDidChangeWindowFocus(hasFocus: boolean): void {
        if (!this.visible) {
            return;
        }

        super.onDidChangeWindowFocus(hasFocus);

        if (this.container) {
            if (hasFocus) {
                this.container.classList.remove('inactive');
            } else {
                this.container.classList.add('inactive');
                this.menubar?.blur();
            }
        }
    }

    protected override onUpdateStateChange(): void {
        if (!this.visible) {
            return;
        }

        super.onUpdateStateChange();
    }

    protected override onDidChangeRecentlyOpened(): void {
        if (!this.visible) {
            return;
        }

        super.onDidChangeRecentlyOpened();
    }

    protected override onUpdateKeybindings(): void {
        if (!this.visible) {
            return;
        }

        super.onUpdateKeybindings();
    }

    protected override registerListeners(): void {
        super.registerListeners();

        this._register(
            addDisposableListener(mainWindow, EventType.RESIZE, () => {
                if (this.menubar && !(isIOS && BrowserFeatures.pointerEvents)) {
                    this.menubar.blur();
                }
            })
        );

        // Mnemonics require fullscreen in web
        if (isWeb) {
            this._register(
                onDidChangeFullscreen((windowId) => {
                    if (windowId === mainWindow.vscodeWindowId) {
                        this.updateMenubar();
                    }
                })
            );
            this._register(this.webNavigationMenu.onDidChange(() => this.updateMenubar()));
            this._register(enableFocusMenuBarAction().event(() => this.menubar?.toggleFocus()));
        }
    }

    get onVisibilityChange(): Event<boolean> {
        return this._onVisibilityChange.event;
    }

    get onFocusStateChange(): Event<boolean> {
        return this._onFocusStateChange.event;
    }

    getMenubarItemsDimensions(): Dimension {
        if (this.menubar) {
            return new Dimension(this.menubar.getWidth(), this.menubar.getHeight());
        }

        return new Dimension(0, 0);
    }

    create(parent: HTMLElement): HTMLElement {
        this.container = parent;

        // Build the menubar
        if (this.container) {
            this.doUpdateMenubar(true);
        }

        return this.container;
    }

    layout(_dimension: Dimension) {
        this.menubar?.update(this.getMenuBarOptions());
    }

    toggleFocus() {
        this.menubar?.toggleFocus();
    }
}

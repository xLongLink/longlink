/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@/vs/base/common/async.js';
import { handleAsync, onUnexpectedError, toError } from '@/vs/base/common/errors.js';
import '@/vs/workbench/browser/parts/media/globalCompositeBar.css';
import {
    $,
    addDisposableListener,
    append,
    clearNode,
    EventHelper,
    EventType,
    getWindow,
    hide,
    runWhenWindowIdle,
    show
} from '@/vs/base/browser/dom.js';
import { StandardKeyboardEvent } from '@/vs/base/browser/keyboardEvent.js';
import { StandardMouseEvent } from '@/vs/base/browser/mouseEvent.js';
import { EventType as TouchEventType, GestureEvent } from '@/vs/base/browser/touch.js';
import { mainWindow } from '@/vs/base/browser/window.js';
import { ActionBar, ActionsOrientation } from '@/ui/base/actionbar/actionbar.js';
import { IBaseActionViewItemOptions } from '@/ui/base/actionbar/actionViewItems.js';
import { AnchorAlignment, AnchorAxisAlignment } from '@/ui/base/contextview/contextview.js';
import { Action, IAction, Separator, SubmenuAction, toAction } from '@/vs/base/common/actions.js';
import { Codicon } from '@/vs/base/common/codicons.js';
import { KeyCode } from '@/vs/base/common/keyCodes.js';
import { Lazy } from '@/vs/base/common/lazy.js';
import { Disposable, DisposableStore } from '@/vs/base/common/lifecycle.js';
import { FileAccess } from '@/vs/base/common/network.js';
import { ThemeIcon } from '@/vs/base/common/themables.js';
import { isString } from '@/vs/base/common/types.js';
import { URI } from '@/vs/base/common/uri.js';
import { localize } from '@/vs/nls.js';
import { getActionBarActions } from '@/vs/platform/actions/browser/menuEntryActionViewItem.js';
import { IMenu, IMenuService, MenuId } from '@/vs/platform/actions/common/actions.js';
import { ICommandService } from '@/vs/platform/commands/common/commands.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@/vs/platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '@/vs/platform/contextview/browser/contextView.js';
import { IDefaultAccountService } from '@/vs/platform/defaultAccount/common/defaultAccount.js';
import { IHoverService } from '@/vs/platform/hover/browser/hover.js';
import { IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@/vs/platform/keybinding/common/keybinding.js';
import { ILogService } from '@/vs/platform/log/common/log.js';
import { IProductService } from '@/vs/platform/product/common/productService.js';
import { ISecretStorageService } from '@/vs/platform/secrets/common/secrets.js';
import { registerIcon } from '@/vs/platform/theme/common/iconRegistry.js';
import { IColorTheme, IThemeService } from '@/vs/platform/theme/common/themeService.js';

import { ACCOUNTS_ACTIVITY_ID, ACCOUNTS_SHARED_SIGN_IN_GROUP } from '@/vs/workbench/common/activity.js';
import { ACTIVITY_BAR_BADGE_BACKGROUND, ACTIVITY_BAR_BADGE_FOREGROUND } from '@/vs/workbench/common/theme.js';
import { IActivityService } from '@/vs/workbench/services/activity/common/activity.js';
import {
    AuthenticationSessionInfo,
    getCurrentAuthenticationSessionInfo
} from '@/vs/workbench/services/authentication/browser/authenticationService.js';
import {
    ACCOUNTS_AVATAR_SETTING,
    AuthenticationSessionAccount,
    IAuthenticationService,
    INTERNAL_AUTH_PROVIDER_PREFIX
} from '@/vs/workbench/services/authentication/common/authentication.js';
import { IBrowserWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/browser/environmentService.js';
import { ILifecycleService, LifecyclePhase } from '@/vs/workbench/services/lifecycle/common/lifecycle.js';
import { IUserDataProfileService } from '@/vs/workbench/services/userDataProfile/common/userDataProfile.js';
import { WORKBENCH_MENU_MOTION_CLASS, workbenchMenuCloseAnimation } from '@/vs/workbench/browser/actions/menuMotion.js';
import {
    CompositeBarAction,
    CompositeBarActionViewItem,
    IActivityHoverOptions,
    ICompositeBarActionViewItemOptions,
    ICompositeBarColors
} from '@/vs/workbench/browser/parts/compositeBarActions.js';

export class GlobalCompositeBar extends Disposable {
    static readonly ACCOUNTS_ICON = registerIcon(
        'accounts-view-bar-icon',
        Codicon.account,
        localize('accountsViewBarIcon', 'Accounts icon in the view bar.')
    );

    readonly element: HTMLElement;

    private readonly globalActivityActionBar: ActionBar;

    constructor(
        private readonly contextMenuActionsProvider: () => IAction[],
        private readonly colors: (theme: IColorTheme) => ICompositeBarColors,
        private readonly activityHoverOptions: IActivityHoverOptions,
        @IConfigurationService configurationService: IConfigurationService,
        @IInstantiationService
        private readonly instantiationService: IInstantiationService
    ) {
        super();

        this.element = $('div');
        const contextMenuAlignmentOptions = () => ({
            anchorAlignment:
                configurationService.getValue('workbench.sideBar.location') === 'left'
                    ? AnchorAlignment.RIGHT
                    : AnchorAlignment.LEFT,
            anchorAxisAlignment: AnchorAxisAlignment.HORIZONTAL
        });
        this.globalActivityActionBar = this._register(
            new ActionBar(this.element, {
                actionViewItemProvider: (_, options) =>
                    this.instantiationService.createInstance(
                        AccountsActivityActionViewItem,
                        this.contextMenuActionsProvider,
                        { ...options, colors: this.colors, hoverOptions: this.activityHoverOptions },
                        contextMenuAlignmentOptions
                    ),
                orientation: ActionsOrientation.VERTICAL,
                ariaLabel: localize('manage', 'Manage'),
                preventLoopNavigation: true
            })
        );

        this.globalActivityActionBar.push(this._register(new Action(ACCOUNTS_ACTIVITY_ID)));
    }

    create(parent: HTMLElement): void {
        parent.appendChild(this.element);
    }

    focus(): void {
        this.globalActivityActionBar.focus(true);
    }

    getHeight(actionHeight: number, actionGap: number): number {
        const count = this.globalActivityActionBar.length();
        return count * actionHeight + Math.max(0, count - 1) * actionGap;
    }
}

export class AccountsActivityActionViewItem extends CompositeBarActionViewItem {
    private profileBadge: HTMLElement | undefined;
    private profileBadgeContent: HTMLElement | undefined;
    private readonly groupedAccounts: Map<string, (AuthenticationSessionAccount & { canSignOut: boolean })[]> =
        new Map();
    private readonly problematicProviders: Set<string> = new Set();

    private initialized = false;
    private sessionFromEmbedder = new Lazy<Promise<AuthenticationSessionInfo | undefined>>(() =>
        getCurrentAuthenticationSessionInfo(this.secretStorageService, this.productService)
    );
    private avatarImg: HTMLImageElement | undefined;
    private readonly platformAccount;

    constructor(
        private readonly contextMenuActionsProvider: () => IAction[],
        options: ICompositeBarActionViewItemOptions,
        private readonly contextMenuAlignmentOptions: () =>
            Readonly<{ anchorAlignment: AnchorAlignment; anchorAxisAlignment: AnchorAxisAlignment }> | undefined,
        @IThemeService themeService: IThemeService,
        @ILifecycleService private readonly lifecycleService: ILifecycleService,
        @IHoverService hoverService: IHoverService,
        @IContextMenuService private readonly contextMenuService: IContextMenuService,
        @IMenuService private readonly menuService: IMenuService,
        @IContextKeyService private readonly contextKeyService: IContextKeyService,
        @IAuthenticationService
        private readonly authenticationService: IAuthenticationService,
        @IUserDataProfileService private readonly userDataProfileService: IUserDataProfileService,
        @IProductService private readonly productService: IProductService,
        @IConfigurationService configurationService: IConfigurationService,
        @IKeybindingService keybindingService: IKeybindingService,
        @ISecretStorageService
        private readonly secretStorageService: ISecretStorageService,
        @ILogService private readonly logService: ILogService,
        @IActivityService private readonly activityService: IActivityService,
        @IInstantiationService instantiationService: IInstantiationService,
        @ICommandService private readonly commandService: ICommandService,
        @IDefaultAccountService
        private readonly defaultAccountService: IDefaultAccountService
    ) {
        const getName = () =>
            userDataProfileService.currentProfile.isDefault
                ? localize('accountsAndSettings', 'Accounts and Settings')
                : localize(
                      'accountsAndSettingsProfile',
                      'Accounts and Settings ({0} Profile)',
                      userDataProfileService.currentProfile.name
                  );
        const action = instantiationService.createInstance(CompositeBarAction, {
            id: ACCOUNTS_ACTIVITY_ID,
            name: getName(),
            classNames: ThemeIcon.asClassNameArray(GlobalCompositeBar.ACCOUNTS_ICON)
        });
        super(
            action,
            { draggable: false, icon: true, hasPopup: true, ...options },
            () => true,
            themeService,
            hoverService,
            configurationService,
            keybindingService
        );

        this._register(action);
        this.platformAccount = instantiationService.invokeFunction(
            (accessor) => accessor.get(IBrowserWorkbenchEnvironmentService).options?.platformAccount
        );
        if (this.platformAccount) {
            const subscription = this._register(
                addDisposableListener(this.platformAccount, 'change', () => this.updateAvatar())
            );
            this._register(addDisposableListener(mainWindow, 'pagehide', (event: PageTransitionEvent) => {
                if (!event.persisted) subscription.dispose();
            }));
        }

        this._register(
            this.userDataProfileService.onDidChangeCurrentProfile(() => {
                this.updateProfileBadge();
                action.compositeBarActionItem = { ...action.compositeBarActionItem, name: getName() };
            })
        );
        this.updateItemActivity();
        this._register(
            this.activityService.onDidChangeActivity((viewContainerOrAction) => {
                if (isString(viewContainerOrAction) && viewContainerOrAction === this.compositeBarActionItem.id) {
                    this.updateItemActivity();
                }
            })
        );
        this.registerListeners();
        this.initialize()?.catch(onUnexpectedError);
    }

    private updateItemActivity(): void {
        (this.action as CompositeBarAction).activities = this.activityService.getActivity(
            this.compositeBarActionItem.id
        );
    }

    override render(container: HTMLElement): void {
        super.render(container);

        this._register(
            addDisposableListener(
                this.container,
                EventType.MOUSE_DOWN,
                handleAsync((e: MouseEvent) =>
                    asPromise(() => {
                        EventHelper.stop(e, true);
                        const isLeftClick = e?.button !== 2;
                        // Left-click run
                        if (isLeftClick) {
                            this.run()?.catch(onUnexpectedError);
                        }
                    })
                )
            )
        );

        // The rest of the activity bar uses context menu event for the context menu, so we match this
        this._register(
            addDisposableListener(this.container, EventType.CONTEXT_MENU, (e: MouseEvent) => {
                const actions = this.contextMenuActionsProvider();
                if (!actions.length) {
                    return;
                }
                e.stopPropagation();

                const event = new StandardMouseEvent(getWindow(this.container), e);

                this.contextMenuService.showContextMenu({
                    getAnchor: () => event,
                    getActions: () => actions,
                    getMenuClassName: () => WORKBENCH_MENU_MOTION_CLASS,
                    closeAnimation: workbenchMenuCloseAnimation
                });
            })
        );

        this._register(
            addDisposableListener(this.container, EventType.KEY_UP, (e: KeyboardEvent) => {
                const event = new StandardKeyboardEvent(e);
                if (event.equals(KeyCode.Enter) || event.equals(KeyCode.Space)) {
                    EventHelper.stop(e, true);
                    this.run()?.catch(onUnexpectedError);
                }
            })
        );

        this._register(
            addDisposableListener(this.container, TouchEventType.Tap, (e: GestureEvent) => {
                EventHelper.stop(e, true);
                this.run()?.catch(onUnexpectedError);
            })
        );
        this.profileBadge = append(container, $('.profile-badge'));
        this.profileBadgeContent = append(this.profileBadge, $('.profile-badge-content'));
        this.updateProfileBadge();
        this.renderAvatar();
    }

    private async run(): Promise<void> {
        const disposables = new DisposableStore();

        const menu = disposables.add(this.menuService.createMenu(MenuId.AccountsContext, this.contextKeyService));
        const settings = disposables.add(this.menuService.createMenu(MenuId.GlobalActivity, this.contextKeyService));
        const actions = await this.resolveMainMenuActions(menu, settings, disposables);
        const { anchorAlignment, anchorAxisAlignment } = this.contextMenuAlignmentOptions() ?? {
            anchorAlignment: undefined,
            anchorAxisAlignment: undefined
        };

        this.contextMenuService.showContextMenu({
            getAnchor: () => this.label,
            anchorAlignment,
            anchorAxisAlignment,
            getActions: () => actions,
            getMenuClassName: () => WORKBENCH_MENU_MOTION_CLASS,
            onHide: () => disposables.dispose(),
            menuActionOptions: { renderShortTitle: true },
            closeAnimation: workbenchMenuCloseAnimation
        });
    }

    private registerListeners(): void {
        this._register(
            this.authenticationService.onDidRegisterAuthenticationProvider(async (e) => {
                await this.addAccountsFromProvider(e.id);
                this.updateAvatar();
            })
        );

        this._register(
            this.authenticationService.onDidUnregisterAuthenticationProvider((e) => {
                this.groupedAccounts.delete(e.id);
                this.problematicProviders.delete(e.id);
                this.updateAvatar();
            })
        );

        this._register(
            this.authenticationService.onDidChangeSessions(async (e) => {
                if (e.event.removed) {
                    for (const removed of e.event.removed) {
                        this.removeAccount(e.providerId, removed.account);
                    }
                }
                for (const changed of [...(e.event.changed ?? []), ...(e.event.added ?? [])]) {
                    try {
                        await this.addOrUpdateAccount(e.providerId, changed.account);
                    } catch (e) {
                        this.logService.error(toError(e));
                    }
                }
                this.updateAvatar();
            })
        );

        this._register(
            this.configurationService.onDidChangeConfiguration((e) => {
                if (e.affectsConfiguration(ACCOUNTS_AVATAR_SETTING)) {
                    this.updateAvatar();
                }
            })
        );

        this._register(
            this.defaultAccountService.onDidChangeDefaultAccount(() => {
                this.updateAvatar();
            })
        );
    }

    // This function exists to ensure that the accounts are added for auth providers that had already been registered
    // before the menu was created.
    private async initialize(): Promise<void> {
        // Resolving the menu doesn't need to happen immediately, so we can wait until after the workbench has been restored
        // and only run this when the system is idle.
        await this.lifecycleService.when(LifecyclePhase.Restored);
        if (this._store.isDisposed) {
            return;
        }
        const disposable = this._register(
            runWhenWindowIdle(
                getWindow(this.element),
                handleAsync(async () => {
                    await this.doInitialize();
                    disposable.dispose();
                })
            )
        );
    }

    private async doInitialize(): Promise<void> {
        // Resolve extension-host-backed GitHub state before exposing agent-specific accounts.
        await this.defaultAccountService.getDefaultAccount();
        if (this._store.isDisposed) {
            return;
        }
        const providerIds = this.authenticationService.getProviderIds();
        const results = await Promise.allSettled(
            providerIds.map((providerId) => this.addAccountsFromProvider(providerId))
        );

        // Log any errors that occurred while initializing. We try to be best effort here to show the most amount of accounts
        for (const result of results) {
            if (result.status === 'rejected') {
                this.logService.error(toError(result.reason));
            }
        }

        this.initialized = true;
        this.updateAvatar();
    }

    private renderAvatar(): void {
        this.avatarImg = $<HTMLImageElement>('img.accounts-avatar');
        this.avatarImg.alt = '';
        this.avatarImg.setAttribute('aria-hidden', 'true');
        this.avatarImg.draggable = false;
        this.avatarImg.referrerPolicy = 'no-referrer';
        this.avatarImg.style.display = 'none';
        this.avatarImg.onerror = () => {
            this.avatarImg!.style.display = 'none';
            this.showInitials();
        };
        append(this.label, this.avatarImg);

        this.updateAvatar();
    }

    private showInitials(): void {
        const user = this.platformAccount?.user;
        this.label.classList.toggle('has-avatar', !!user);
        if (!user) return;
        const words = (user.name.trim() || user.email).split(/\s+/);
        const initials = words.length > 1 ? [words[0], words[words.length - 1]] : words;
        this.label.dataset.initials = initials
            .map((word) => Array.from(word)[0])
            .join('')
            .toUpperCase();
    }

    private updateAvatar(): void {
        if (!this.avatarImg) {
            return;
        }

        let avatarIcon: URI | undefined;
        delete this.label.dataset.initials;
        if (this.configurationService.getValue<boolean>(ACCOUNTS_AVATAR_SETTING)) {
            const user = this.platformAccount?.user;
            if (user) {
                this.label.classList.add('has-avatar');
                this.avatarImg.style.display = user.avatar ? '' : 'none';
                if (user.avatar) this.avatarImg.src = user.avatar;
                else {
                    this.avatarImg.removeAttribute('src');
                    this.showInitials();
                }
                return;
            }
            avatarIcon = this.getDefaultAccountAvatarIcon();
            if (!avatarIcon) {
                for (const accounts of this.groupedAccounts.values()) {
                    for (const account of accounts) {
                        if (account.icon) {
                            avatarIcon = account.icon;
                            break;
                        }
                    }
                    if (avatarIcon) {
                        break;
                    }
                }
            }
        }

        if (avatarIcon) {
            this.avatarImg.src = FileAccess.uriToBrowserUri(avatarIcon).toString(true);
            this.avatarImg.style.display = '';
            this.label.classList.add('has-avatar');
        } else {
            this.avatarImg.removeAttribute('src');
            this.avatarImg.style.display = 'none';
            this.label.classList.remove('has-avatar');
        }
    }

    private getDefaultAccountAvatarIcon(): URI | undefined {
        const currentDefaultAccount = this.defaultAccountService.currentDefaultAccount;
        if (!currentDefaultAccount) {
            return undefined;
        }

        const accounts = this.groupedAccounts.get(currentDefaultAccount.authenticationProvider.id);
        return accounts?.find((account) => account.label === currentDefaultAccount.accountName)?.icon;
    }

    //#region overrides

    private async resolveMainMenuActions(
        accountsMenu: IMenu,
        settings: IMenu,
        disposables: DisposableStore
    ): Promise<IAction[]> {
        const providers = this.authenticationService
            .getProviderIds()
            .filter((p) => !p.startsWith(INTERNAL_AUTH_PROVIDER_PREFIX));
        const otherCommands = accountsMenu.getActions();
        let menus: IAction[] = [];

        const registeredProviders = providers.filter(
            (providerId) => !this.authenticationService.isDynamicAuthenticationProvider(providerId)
        );
        const dynamicProviders = providers.filter((providerId) =>
            this.authenticationService.isDynamicAuthenticationProvider(providerId)
        );

        if (!this.initialized) {
            menus.push(
                disposables.add(new Action('noAccountsAvailable', localize('loading', 'Loading...'), undefined, false))
            );
        } else {
            for (const providerId of registeredProviders) {
                const provider = this.authenticationService.getProvider(providerId);
                const accounts = this.groupedAccounts.get(providerId);
                if (!accounts) {
                    if (this.problematicProviders.has(providerId)) {
                        const providerUnavailableAction = disposables.add(
                            new Action(
                                'providerUnavailable',
                                localize('authProviderUnavailable', '{0} is currently unavailable', provider.label),
                                undefined,
                                false
                            )
                        );
                        menus.push(providerUnavailableAction);
                        // try again in the background so that if the failure was intermittent, we can resolve it on the next showing of the menu
                        try {
                            await this.addAccountsFromProvider(providerId);
                        } catch (e) {
                            this.logService.error(toError(e));
                        }
                    }
                    continue;
                }

                const canUseMcp = !!provider.authorizationServers?.length;
                for (const account of accounts) {
                    const manageExtensionsAction = toAction({
                        id: `configureSessions${account.label}`,
                        label: localize('manageTrustedExtensions', 'Manage Trusted Extensions'),
                        enabled: true,
                        run: () =>
                            this.commandService.executeCommand('_manageTrustedExtensionsForAccount', {
                                providerId,
                                accountLabel: account.label
                            })
                    });

                    const providerSubMenuActions: IAction[] = [manageExtensionsAction];
                    if (canUseMcp) {
                        const manageMCPAction = toAction({
                            id: `configureSessions${account.label}`,
                            label: localize('manageTrustedMCPServers', 'Manage Trusted MCP Servers'),
                            enabled: true,
                            run: () =>
                                this.commandService.executeCommand('_manageTrustedMCPServersForAccount', {
                                    providerId,
                                    accountLabel: account.label
                                })
                        });
                        providerSubMenuActions.push(manageMCPAction);
                    }
                    if (account.canSignOut) {
                        providerSubMenuActions.push(
                            toAction({
                                id: 'signOut',
                                label: localize('signOut', 'Sign Out'),
                                enabled: true,
                                run: () =>
                                    this.commandService.executeCommand('_signOutOfAccount', {
                                        providerId,
                                        accountLabel: account.label
                                    })
                            })
                        );
                    }

                    const providerSubMenu = new SubmenuAction(
                        'activitybar.submenu',
                        `${account.label} (${provider.label})`,
                        providerSubMenuActions
                    );
                    menus.push(providerSubMenu);
                }
            }

            if (dynamicProviders.length && registeredProviders.length) {
                menus.push(new Separator());
            }

            for (const providerId of dynamicProviders) {
                const provider = this.authenticationService.getProvider(providerId);
                const accounts = this.groupedAccounts.get(providerId);
                // Provide _some_ discoverable way to manage dynamic authentication providers.
                // This will either show up inside the account submenu or as a top-level menu item if there
                // are no accounts.
                const manageDynamicAuthProvidersAction = toAction({
                    id: 'manageDynamicAuthProviders',
                    label: localize('manageDynamicAuthProviders', 'Manage Dynamic Authentication Providers...'),
                    enabled: true,
                    run: () =>
                        this.commandService.executeCommand('workbench.action.removeDynamicAuthenticationProviders')
                });
                if (!accounts) {
                    if (this.problematicProviders.has(providerId)) {
                        const providerUnavailableAction = disposables.add(
                            new Action(
                                'providerUnavailable',
                                localize('authProviderUnavailable', '{0} is currently unavailable', provider.label),
                                undefined,
                                false
                            )
                        );
                        menus.push(providerUnavailableAction);
                        // try again in the background so that if the failure was intermittent, we can resolve it on the next showing of the menu
                        try {
                            await this.addAccountsFromProvider(providerId);
                        } catch (e) {
                            this.logService.error(toError(e));
                        }
                    }
                    menus.push(manageDynamicAuthProvidersAction);
                    continue;
                }

                for (const account of accounts) {
                    // TODO@TylerLeonhardt: Is there a nice way to bring this back?
                    // const manageExtensionsAction = toAction({
                    // 	id: `configureSessions${account.label}`,
                    // 	label: localize('manageTrustedExtensions', "Manage Trusted Extensions"),
                    // 	enabled: true,
                    // 	run: () => this.commandService.executeCommand('_manageTrustedExtensionsForAccount', { providerId, accountLabel: account.label })
                    // });

                    const providerSubMenuActions: IAction[] = [];
                    const manageMCPAction = toAction({
                        id: `configureSessions${account.label}`,
                        label: localize('manageTrustedMCPServers', 'Manage Trusted MCP Servers'),
                        enabled: true,
                        run: () =>
                            this.commandService.executeCommand('_manageTrustedMCPServersForAccount', {
                                providerId,
                                accountLabel: account.label
                            })
                    });
                    providerSubMenuActions.push(manageMCPAction);
                    providerSubMenuActions.push(manageDynamicAuthProvidersAction);
                    if (account.canSignOut) {
                        providerSubMenuActions.push(
                            toAction({
                                id: 'signOut',
                                label: localize('signOut', 'Sign Out'),
                                enabled: true,
                                run: () =>
                                    this.commandService.executeCommand('_signOutOfAccount', {
                                        providerId,
                                        accountLabel: account.label
                                    })
                            })
                        );
                    }

                    const providerSubMenu = new SubmenuAction(
                        'activitybar.submenu',
                        `${account.label} (${provider.label})`,
                        providerSubMenuActions
                    );
                    menus.push(providerSubMenu);
                }
            }
        }

        const sharedAccountCommandGroups = otherCommands.filter(([group]) => group === ACCOUNTS_SHARED_SIGN_IN_GROUP);
        const remainingCommandGroups = otherCommands.filter(([group]) => group !== ACCOUNTS_SHARED_SIGN_IN_GROUP);
        const appendCommandGroups = (groups: typeof otherCommands) => {
            for (const [, actions] of groups) {
                if (menus.length && actions.length) {
                    menus.push(new Separator());
                }
                menus = menus.concat(actions);
            }
        };
        appendCommandGroups(sharedAccountCommandGroups);

        appendCommandGroups(remainingCommandGroups);

        const account = this.platformAccount;
        const navigation = account?.navigation;
        if (navigation) {
            const groups = navigation.groups.map(({ label, entries }) =>
                new SubmenuAction(
                    `platform.${label}`,
                    label,
                    entries.map(({ label, href }) => toAction({ id: href, label, run: () => navigation.open(href) }))
                )
            );
            if (account.user) {
                groups.push(
                    new SubmenuAction(
                        'platform.organizations',
                        localize('switchOrganization', 'Switch organization'),
                        navigation.organizations.map(({ name, href }) =>
                            toAction({ id: href, label: name, run: () => navigation.open(href) })
                        )
                    )
                );
            }
            menus = Separator.join(groups, menus);
        }
        if (account?.user) {
            menus = Separator.join(
                [
                    disposables.add(new Action('platform.name', account.user.name, undefined, false)),
                    disposables.add(new Action('platform.email', account.user.email, undefined, false)),
                    toAction({
                        id: 'platform.logout',
                        label: localize('platformSignOut', 'Sign Out'),
                        run: () => account.signOut()
                    })
                ],
                menus
            );
        } else if (account) {
            menus = Separator.join(
                [toAction({ id: 'platform.login', label: localize('platformSignIn', 'Sign in'), run: () => account.signIn() })],
                menus
            );
        }
        return Separator.join(menus, getActionBarActions(settings.getActions({ renderShortTitle: true })).secondary);
    }

    //#endregion

    //#region groupedAccounts helpers

    private async addOrUpdateAccount(providerId: string, account: AuthenticationSessionAccount): Promise<void> {
        let accounts = this.groupedAccounts.get(providerId);
        if (!accounts) {
            accounts = [];
            this.groupedAccounts.set(providerId, accounts);
        }

        const sessionFromEmbedder = await this.sessionFromEmbedder.value;
        let canSignOut = true;
        if (
            sessionFromEmbedder && // if we have a session from the embedder
            !sessionFromEmbedder.canSignOut && // and that session says we can't sign out
            (await this.authenticationService.getSessions(providerId)) // and that session is associated with the account we are adding/updating
                .some((s) => s.id === sessionFromEmbedder.id && s.account.id === account.id)
        ) {
            canSignOut = false;
        }

        const existingAccount = accounts.find((a) => a.label === account.label);
        if (existingAccount) {
            // if we have an existing account and we discover that we
            // can't sign out of it, update the account to mark it as "can't sign out"
            if (!canSignOut) {
                existingAccount.canSignOut = canSignOut;
            }
            existingAccount.icon = account.icon;
        } else {
            accounts.push({ ...account, canSignOut });
        }
    }

    private removeAccount(providerId: string, account: AuthenticationSessionAccount): void {
        const accounts = this.groupedAccounts.get(providerId);
        if (!accounts) {
            return;
        }

        const index = accounts.findIndex((a) => a.id === account.id);
        if (index === -1) {
            return;
        }

        accounts.splice(index, 1);
        if (accounts.length === 0) {
            this.groupedAccounts.delete(providerId);
        }
    }

    private async addAccountsFromProvider(providerId: string): Promise<void> {
        try {
            const sessions = await this.authenticationService.getSessions(providerId);
            this.problematicProviders.delete(providerId);

            for (const session of sessions) {
                try {
                    await this.addOrUpdateAccount(providerId, session.account);
                } catch (e) {
                    this.logService.error(toError(e));
                }
            }
        } catch (e) {
            this.logService.error(toError(e));
            this.problematicProviders.add(providerId);
        }
    }

    //#endregion

    private updateProfileBadge(): void {
        if (!this.profileBadge || !this.profileBadgeContent) {
            return;
        }

        clearNode(this.profileBadgeContent);
        hide(this.profileBadge);

        if (this.userDataProfileService.currentProfile.isDefault) {
            return;
        }

        if ((this.action as CompositeBarAction).activities.length > 0) {
            return;
        }

        show(this.profileBadge);
        this.profileBadgeContent.classList.add('profile-text-overlay');
        this.profileBadgeContent.textContent = this.userDataProfileService.currentProfile.name
            .substring(0, 2)
            .toUpperCase();
    }

    protected override updateActivity(): void {
        super.updateActivity();
        this.updateProfileBadge();
    }
}

export class SimpleAccountActivityActionViewItem extends AccountsActivityActionViewItem {
    constructor(
        hoverOptions: IActivityHoverOptions,
        options: IBaseActionViewItemOptions,
        @IThemeService themeService: IThemeService,
        @ILifecycleService lifecycleService: ILifecycleService,
        @IHoverService hoverService: IHoverService,
        @IContextMenuService contextMenuService: IContextMenuService,
        @IMenuService menuService: IMenuService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IAuthenticationService authenticationService: IAuthenticationService,
        @IUserDataProfileService
        userDataProfileService: IUserDataProfileService,
        @IProductService productService: IProductService,
        @IConfigurationService configurationService: IConfigurationService,
        @IKeybindingService keybindingService: IKeybindingService,
        @ISecretStorageService secretStorageService: ISecretStorageService,
        @ILogService logService: ILogService,
        @IActivityService activityService: IActivityService,
        @IInstantiationService instantiationService: IInstantiationService,
        @ICommandService commandService: ICommandService,
        @IDefaultAccountService defaultAccountService: IDefaultAccountService
    ) {
        super(
            () => [],
            {
                ...options,
                colors: (theme) => ({
                    badgeBackground: theme.getColor(ACTIVITY_BAR_BADGE_BACKGROUND),
                    badgeForeground: theme.getColor(ACTIVITY_BAR_BADGE_FOREGROUND)
                }),
                hoverOptions,
                compact: true
            },
            () => undefined,
            themeService,
            lifecycleService,
            hoverService,
            contextMenuService,
            menuService,
            contextKeyService,
            authenticationService,
            userDataProfileService,
            productService,
            configurationService,
            keybindingService,
            secretStorageService,
            logService,
            activityService,
            instantiationService,
            commandService,
            defaultAccountService
        );
    }
}

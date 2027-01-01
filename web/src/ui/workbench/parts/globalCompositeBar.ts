/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '@/ui/workbench/parts/media/globalCompositeBar.css';
import {
    $,
    addDisposableListener,
    append,
    clearNode,
    EventHelper,
    EventType,
    getWindow,
    hide,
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
import { Disposable, DisposableStore } from '@/vs/base/common/lifecycle.js';
import { ThemeIcon } from '@/vs/base/common/themables.js';
import { isString } from '@/vs/base/common/types.js';
import { localize } from '@/vs/nls.js';
import { getActionBarActions } from '@/ui/base/actions/menuEntryActionViewItem.js';
import { IMenu, IMenuService, MenuId } from '@/vs/platform/actions/common/actions.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@/vs/platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '@/vs/platform/contextview/browser/contextView.js';
import { IHoverService } from '@/vs/platform/hover/browser/hover.js';
import { IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@/vs/platform/keybinding/common/keybinding.js';
import { registerIcon } from '@/vs/platform/theme/common/iconRegistry.js';
import { IColorTheme, IThemeService } from '@/vs/platform/theme/common/themeService.js';

import { ACCOUNTS_ACTIVITY_ID, ACCOUNTS_AVATAR_SETTING } from '@/vs/workbench/common/activity.js';
import { ACTIVITY_BAR_BADGE_BACKGROUND, ACTIVITY_BAR_BADGE_FOREGROUND } from '@/vs/workbench/common/theme.js';
import { IActivityService } from '@/vs/workbench/services/activity/common/activity.js';
import { IBrowserWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/browser/environmentService.js';
import { IUserDataProfileService } from '@/vs/workbench/services/userDataProfile/common/userDataProfile.js';
import { WORKBENCH_MENU_MOTION_CLASS, workbenchMenuCloseAnimation } from '@/ui/workbench/actions/menuMotion.js';
import {
    CompositeBarAction,
    CompositeBarActionViewItem,
    IActivityHoverOptions,
    ICompositeBarActionViewItemOptions,
    ICompositeBarColors
} from '@/ui/workbench/parts/compositeBarActions.js';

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
    private avatarImg: HTMLImageElement | undefined;
    private readonly platformAccount;

    constructor(
        private readonly contextMenuActionsProvider: () => IAction[],
        options: ICompositeBarActionViewItemOptions,
        private readonly contextMenuAlignmentOptions: () =>
            Readonly<{ anchorAlignment: AnchorAlignment; anchorAxisAlignment: AnchorAxisAlignment }> | undefined,
        @IThemeService themeService: IThemeService,
        @IHoverService hoverService: IHoverService,
        @IContextMenuService private readonly contextMenuService: IContextMenuService,
        @IMenuService private readonly menuService: IMenuService,
        @IContextKeyService private readonly contextKeyService: IContextKeyService,
        @IUserDataProfileService private readonly userDataProfileService: IUserDataProfileService,
        @IConfigurationService configurationService: IConfigurationService,
        @IKeybindingService keybindingService: IKeybindingService,
        @IActivityService private readonly activityService: IActivityService,
        @IInstantiationService instantiationService: IInstantiationService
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
        this._register(
            this.configurationService.onDidChangeConfiguration((event) => {
                if (event.affectsConfiguration(ACCOUNTS_AVATAR_SETTING)) this.updateAvatar();
            })
        );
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
                (event: MouseEvent) => {
                    EventHelper.stop(event, true);
                    if (event.button !== 2) this.run();
                }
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
                    this.run();
                }
            })
        );

        this._register(
            addDisposableListener(this.container, TouchEventType.Tap, (e: GestureEvent) => {
                EventHelper.stop(e, true);
                this.run();
            })
        );
        this.profileBadge = append(container, $('.profile-badge'));
        this.profileBadgeContent = append(this.profileBadge, $('.profile-badge-content'));
        this.updateProfileBadge();
        this.renderAvatar();
    }

    private run(): void {
        const disposables = new DisposableStore();

        const settings = disposables.add(this.menuService.createMenu(MenuId.GlobalActivity, this.contextKeyService));
        const actions = this.resolveMainMenuActions(settings, disposables);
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
        }
        this.avatarImg.removeAttribute('src');
        this.avatarImg.style.display = 'none';
        this.label.classList.remove('has-avatar');
    }

    private resolveMainMenuActions(settings: IMenu, disposables: DisposableStore): IAction[] {
        let menus: IAction[] = [];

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
            menus = groups;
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
        @IHoverService hoverService: IHoverService,
        @IContextMenuService contextMenuService: IContextMenuService,
        @IMenuService menuService: IMenuService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IUserDataProfileService
        userDataProfileService: IUserDataProfileService,
        @IConfigurationService configurationService: IConfigurationService,
        @IKeybindingService keybindingService: IKeybindingService,
        @IActivityService activityService: IActivityService,
        @IInstantiationService instantiationService: IInstantiationService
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
            hoverService,
            contextMenuService,
            menuService,
            contextKeyService,
            userDataProfileService,
            configurationService,
            keybindingService,
            activityService,
            instantiationService
        );
    }
}

import { flushSync, mount, unmount } from 'svelte';

import { api, ApiError, read } from '@/lib/api';
import { applyAppearance, applyTheme, resetTheme } from '@/lib/appearance';
import { zCurrentUser, zUserOrganizationMembership } from '@/lib/generated/platform-api-v1/zod.gen';
import Profile from '@/site/dialogs/Profile.svelte';
import { openSettings } from '@/site/dialogs/settings';
import { signIn } from '@/site/dialogs/sign-in';
import { message } from '@/site/forms';
import { navigation } from '@/site/layouts/navigation';
import { fallbackAvatar } from '@/site/layouts/sidebar';
import type { SidebarModel } from '@/site/layouts/sidebar';
import { resolveRoute, type SiteRoute } from '@/site/paths';
import { Preferences } from '@/site/preferences';
import Shell from '@/site/Shell.svelte';
import Status from '@/site/Status.svelte';
import { type View, view } from '@/site/view';
import type { WorkspaceHost } from '@/site/workspaces/workspaces';
import type { Session } from '@/workbench/browser/session';
import '@/site/index.css';
import '@vscode/codicons/dist/codicon.css';
import '@/site/editor.css';

const root = document.getElementById('root')!;
const loading = view(Status, { text: 'Loading…' });
let disposeStatus: (() => void) | undefined;
function renderStatus(page?: View) {
    disposeStatus?.();
    disposeStatus = page?.(root);
}

let app: ReturnType<typeof Shell> | undefined;
const createOrganization = () => app?.createOrganization();
function clearShell() {
    if (!app) return;
    void unmount(app);
    app = undefined;
}
const account: Session['account'] & { user?: { administrator: boolean } } = Object.assign(new EventTarget(), {
    applyTheme,
    showMenu: (settings: () => void) => app?.showMenu(settings),
    renderProfile(container: HTMLElement) {
        if (!user) return;
        const id = user.id;
        const dispose = view(Profile, {
            user,
            saved: (updated: User) => {
                if (root.hidden || user?.id !== id || updated.id !== id) return;
                setUser(updated);
                app?.updateUser(account.user ?? null);
            }
        })(container);
        container.addEventListener('unauthorized', unauthorized);
        return () => {
            container.removeEventListener('unauthorized', unauthorized);
            dispose();
        };
    },
    signIn: () => promptSignIn(),
    signOut: async () => {
        const owner = user?.id;
        if (!owner || root.hidden || root.inert) return;
        if (app?.hasDirty() && !confirm('Sign out and close all editors? Unsaved changes may be lost.')) return;
        root.inert = true;
        try {
            try {
                await preferences?.flush();
            } catch (error) {
                if (root.hidden || owner !== user?.id) return;
                if (error instanceof ApiError && error.status === 401) return route(true);
                if (!confirm('Could not save your editor preferences. Discard unsynced preferences and sign out?'))
                    return;
            }
            if (root.hidden || owner !== user?.id) return;
            await api('/api/v1/auth/logout', 'POST', undefined, AbortSignal.timeout(15000), owner);
            if (root.hidden || owner !== user?.id) return;
            setUser(null);
            history.replaceState(null, '', '/');
            void route();
        } catch (error) {
            if (error instanceof ApiError && error.status === 401) return route(true);
            throw error;
        } finally {
            root.inert = false;
        }
    }
});
type User = ReturnType<typeof zCurrentUser.parse>;
let user: User | null = null;
let preferences: Preferences | undefined;
let organizations: SidebarModel['organizations'] = [];
let request: AbortController;
let accountLoaded = false;

function confirmSampleClose() {
    return !app?.hasDirty() || confirm('Close the sample project when you sign in? Unsaved changes will be lost.');
}

function promptSignIn(refresh: (verified: User) => Promise<void> = (verified) => route(true, verified)) {
    if (!confirmSampleClose()) {
        if (!resolveRoute(location).home) navigate('/', true);
        return;
    }
    signIn(refresh);
}

function setUser(value: User | null) {
    if (user?.id !== value?.id) {
        resetTheme();
        cancelMembershipRefreshes();
        clearShell();
        organizations = [];
        preferences?.dispose();
        preferences = value ? new Preferences(value.id, value.preferences ?? {}) : undefined;
        account.preferences = preferences;
    } else if (value?.preferences) {
        preferences?.load(value.preferences);
    }
    user = value;
    const avatar = value && URL.parse(value.avatar);
    account.user = value
        ? {
              ...value,
              fallbackAvatar: fallbackAvatar(value.name),
              avatar: avatar && ['http:', 'https:'].includes(avatar.protocol) ? avatar.href : ''
          }
        : undefined;
    account.dispatchEvent(new Event('change'));
    applyAppearance(value?.theme);
}

function navigate(href: string, replace = false) {
    if (replace) history.replaceState(null, '', href);
    else history.pushState(null, '', href);
    void route();
}

function membershipNavigation(target: SiteRoute) {
    return {
        ...navigation(target, user, organizations),
        organizations: [{ id: '', name: 'Your account' }, ...organizations]
    };
}

let membershipVersion = 0;
let membershipRefreshes = new AbortController();

function cancelMembershipRefreshes() {
    membershipRefreshes.abort();
    membershipRefreshes = new AbortController();
}

async function loadMemberships(signal: AbortSignal, owner: string) {
    const version = ++membershipVersion;
    const rows = await read('/api/v1/me/organizations', zUserOrganizationMembership.array(), signal, owner);
    signal.throwIfAborted();
    if (version !== membershipVersion || user?.id !== owner) return false;
    organizations = rows.map((row) => row.organization);
    return true;
}

function shell(target: SiteRoute, page: View = loading, error = false) {
    const host: WorkspaceHost = {
        account,
        user: user?.id ?? '',
        dismiss: () => navigate(location.pathname + location.search, true)
    };
    const model: SidebarModel = {
        ...membershipNavigation(target),
        user: account.user ?? null,
        navigate,
        route: target,
        createOrganization,
        settings: (editorSettings) => openSettings(account, editorSettings),
        signIn: account.signIn,
        signOut: account.signOut
    };
    if (target.path === '/user/organizations') model.directory = page;
    const state = { model, host, error, page: target.workspace ? undefined : page };
    if (!app) {
        renderStatus();
        app = mount(Shell, {
            target: root,
            props: { initial: state, retry: () => route(), refresh: () => route(true) }
        });
    } else {
        flushSync(() => app?.update(state));
    }
}

function lockEditors() {
    if (!user || !app?.hasDirty()) return false;
    request.abort();
    cancelMembershipRefreshes();
    preferences?.pause();
    root.hidden = true;
    flushSync(() => app?.lock());
    document.title = 'Sign in | LongLink';
    for (const dialog of document.querySelectorAll<HTMLDialogElement>('body > dialog[open]')) dialog.close();
    signIn(
        async (verified) => {
            if (verified.id !== user?.id) return;
            preferences?.resume();
            root.hidden = false;
            await route(true, verified);
        },
        {
            owner: user.id,
            discard() {
                setUser(null);
                root.hidden = false;
                void route(true);
            }
        }
    );
    return true;
}

let checkingAccount: AbortSignal | undefined;
async function loadAccount(signal: AbortSignal) {
    checkingAccount = signal;
    try {
        return await read('/api/v1/me', zCurrentUser, AbortSignal.any([signal, AbortSignal.timeout(30000)]));
    } catch (error) {
        if (!(error instanceof ApiError && error.status === 401)) throw error;
        return null;
    } finally {
        if (checkingAccount === signal) checkingAccount = undefined;
    }
}

let editorUrl = '/';
async function route(refresh = false, verified?: User) {
    const target = resolveRoute(location);
    const { pathname, search, hash } = target;
    if (pathname !== location.pathname) history.replaceState(null, '', pathname + search + hash);
    if (root.hidden) {
        if (!target.editor) history.replaceState(null, '', '/');
        return;
    }
    if (target.editor) editorUrl = target.path === '/user/settings' ? '/' : pathname + search + hash;
    else if (app?.hasDirty() && !confirm('Close all editors? Unsaved changes may be lost.')) {
        history.pushState(null, '', editorUrl);
        return;
    }
    request?.abort();
    request = new AbortController();
    const { signal } = request;
    if (target.path === '/user/settings') {
        history.replaceState(null, '', '/');
        const home = resolveRoute(location);
        await load(home, signal, refresh, verified);
        if (signal.aborted) return;
        if (user) return openSettings(account);
        promptSignIn(async (verified) => {
            if (signal.aborted) return route(true, verified);
            await load(home, signal, true, verified);
            if (!signal.aborted && user) openSettings(account);
        });
        return;
    }
    await load(target, signal, refresh, verified);
}

async function load(target: SiteRoute, signal: AbortSignal, refresh = false, verified?: User) {
    const { path, home, editor } = target;
    if (!editor) {
        clearShell();
        renderStatus(loading);
    } else if (!home || accountLoaded) shell(target);
    else if (!root.childElementCount) renderStatus(loading);
    try {
        if (home && accountLoaded && !refresh) return;
        if ((editor && (!accountLoaded || refresh)) || path === '/login') {
            accountLoaded = false;
            const value = verified ?? (await loadAccount(signal));
            signal.throwIfAborted();
            if (value?.id !== user?.id) {
                if (lockEditors()) return;
                if (!user && !verified && !confirmSampleClose()) {
                    accountLoaded = true;
                    navigate('/', true);
                    return;
                }
            }
            setUser(value);
        }
        if (!editor) {
            const { auth } = await import('@/site/routes/auth');
            signal.throwIfAborted();
            const page = await auth(path, signal, user !== null);
            if (!signal.aborted) renderStatus(view(Status, { page }));
            return;
        }
        if (user && !accountLoaded) {
            if (!app) renderStatus(loading);
            await loadMemberships(signal, user.id);
        }
        signal.throwIfAborted();
        if (!accountLoaded) {
            accountLoaded = true;
            shell(target);
        }
        if (home) return;
        if (!user) {
            shell(target, view(Status, { text: 'Sign in', action: account.signIn }));
            account.signIn();
            return;
        }
        const { settings } = await import('@/site/routes/settings');
        signal.throwIfAborted();
        const owner = user.id;
        const accountSignal = membershipRefreshes.signal;
        const page = await settings(target, {
            user,
            signal,
            navigate: (href, options) => {
                if (signal.aborted) return;
                if (options?.refresh) accountLoaded = false;
                navigate(href);
            },
            refresh: async (scope) => {
                if (accountSignal.aborted) return;
                if (!signal.aborted) return route(scope === 'account');
                if (checkingAccount === request.signal) return;
                if (path === '/user/organizations' && resolveRoute(location).path === path) {
                    return route(scope === 'account');
                }
                if (scope !== 'account') return;
                const updated = await loadMemberships(accountSignal, owner);
                if (!updated || accountSignal.aborted || !accountLoaded) return;
                const current = resolveRoute(location);
                if (current.path === '/user/organizations') return route();
                app?.updateMemberships(membershipNavigation(current));
            }
        });
        if (signal.aborted) return;
        flushSync(() => app?.showPage(page));
    } catch (error) {
        if (signal.aborted) return;
        accountLoaded = false;
        if (error instanceof ApiError && error.status === 401) {
            if (lockEditors()) return;
            setUser(null);
        }
        if (home) return shell(target, undefined, true);
        const page = view(Status, { text: message(error), retry: () => route() });
        if (editor) shell(target, page);
        else renderStatus(page);
    }
}

function unauthorized(event: Event) {
    if (!user || root.hidden) return;
    if (
        checkingAccount === request.signal &&
        event.currentTarget === root &&
        !(event.target instanceof HTMLFormElement)
    )
        return;
    event.stopPropagation();
    void route(true);
}
root.addEventListener('unauthorized', unauthorized);
root.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
        return;
    const link = event.target instanceof Element && event.target.closest('a');
    if (!link || link.target || link.origin !== location.origin || !resolveRoute(link).editor) return;
    event.preventDefault();
    link.closest<HTMLElement>(':popover-open')?.hidePopover();
    navigate(link.href);
});
window.addEventListener('popstate', () => route());
void route();

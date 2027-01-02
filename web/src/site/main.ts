import { html, render } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { createRef, ref } from 'lit/directives/ref.js';

import { api, ApiError, read } from '@/lib/api';
import { appearanceCacheKey, clearAppearanceCache } from '@/lib/appearance';
import { zCurrentUser, zUserOrganizationMembership } from '@/lib/generated/platform-api-v1/zod.gen';
import { navigation } from '@/site/layouts/navigation';
import { fallbackAvatar } from '@/site/layouts/sidebar';
import type { Session } from '@/workbench/browser/session';
import '@/site/workspaces/workspaces';
import { organization } from '@/site/dialogs/organization';
import { profile } from '@/site/dialogs/profile';
import { openSettings } from '@/site/dialogs/settings';
import { signIn } from '@/site/dialogs/sign-in';
import { message } from '@/site/forms';
import type { EditorSidebar, SidebarModel } from '@/site/layouts/sidebar';
import { Preferences } from '@/site/preferences';
import type { WorkspaceHost, Workspaces } from '@/site/workspaces/workspaces';
import '@/site/index.css';
import '@vscode/codicons/dist/codicon.css';
import '@/site/editor.css';

const root = document.getElementById('root')!;
const organizationDialog = createRef<HTMLDialogElement>();
const sidebar = createRef<EditorSidebar>();
const createOrganization = () => organizationDialog.value?.showModal();
const account: Session['account'] = Object.assign(new EventTarget(), {
    showMenu: (settings: () => void) => sidebar.value?.showMenu(settings),
    renderProfile(container: HTMLElement) {
        if (!user) return;
        const id = user.id;
        render(
            profile(user, (updated) => {
                if (user?.id !== id || updated.id !== id) return;
                setUser(updated);
                if (sidebar.value) sidebar.value.model = { ...sidebar.value.model, user: updated };
            }),
            container
        );
    },
    signIn: () => void signIn((verified) => route(true, verified)),
    signOut: async () => {
        if (
            root.querySelector<Workspaces>('x-workspaces')?.hasDirty &&
            !confirm('Sign out and close all editors? Unsaved changes may be lost.')
        )
            return;
        await preferences?.flush();
        await api('/api/v1/auth/logout', 'POST');
        setUser(null);
        history.replaceState(null, '', '/');
        void route();
    }
});
type User = ReturnType<typeof zCurrentUser.parse>;
let user: User | null = null;
let preferences: Preferences | undefined;
let organizations: SidebarModel['organizations'] = [];
let request: AbortController;
let accountLoaded = false;

function setUser(value: User | null) {
    if (!value) clearAppearanceCache();
    if (user?.id !== value?.id) {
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
    const theme = value?.theme ?? 'system';
    if (theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
    try {
        if (value) localStorage.setItem(appearanceCacheKey, JSON.stringify({ theme }));
    } catch {}
}

function navigate(href: string, state?: string, replace = false) {
    if (replace) history.replaceState(state, '', href);
    else history.pushState(state, '', href);
    void route();
}

function shell(path: string, error = false) {
    const home = path === '/';
    const requested = home
        ? new URLSearchParams(location.search).get('organization')
        : path.match(/^\/orgs\/([^/]+)/)?.[1];
    const choices = [{ id: '', name: 'Your account' }, ...organizations];
    const id = organizations.find((org) => org.id === requested)?.id ?? '';
    const groups = navigation(id, user, path, location, organizations);
    const host: WorkspaceHost = {
        home,
        account,
        organizations: choices,
        organization: id,
        user: user?.id ?? '',
        navigate,
        connecting: location.hash === '#connect',
        viewer: location.hash === '#viewer',
        dismiss: () => navigate(location.pathname + location.search, undefined, true),
        showEditors: (model) => {
            if (sidebar.value) sidebar.value.connections = model;
        }
    };
    const model: SidebarModel = {
        id,
        user,
        organizations: choices,
        groups,
        navigate,
        href: location.href,
        createOrganization,
        settings: (editorSettings) => openSettings(account, editorSettings),
        signIn: account.signIn,
        signOut: account.signOut
    };
    render(
        html`<div class="editor-shell">
            <x-editor-sidebar ${ref(sidebar)} .model=${model}></x-editor-sidebar>
            <div class="editor-content">
                ${error ? html`<button @click=${() => route()}>Unable to load account or organizations. Retry</button>` : null}
                <x-workspaces .host=${host}></x-workspaces>
                ${home ? null : html`<main data-editor-settings class="settings"></main>`}
                ${
                    user
                        ? keyed(
                              user.id,
                              organization(organizationDialog, () => route(true))
                          )
                        : null
                }
            </div>
        </div>`,
        root
    );
}

async function loadAccount(signal: AbortSignal) {
    try {
        const value = await read('/api/v1/me', zCurrentUser, signal);
        signal.throwIfAborted();
        setUser(value);
    } catch (error) {
        signal.throwIfAborted();
        if (!(error instanceof ApiError && error.status === 401)) throw error;
        setUser(null);
    }
}

function isEditor(path: string) {
    return path === '/' || /^\/(admin|orgs|user)\//.test(path);
}

async function route(refresh = false, verified?: User) {
    request?.abort();
    request = new AbortController();
    const { signal } = request;
    const path = location.pathname.replace(/\/$/, '') || '/';
    if (path === '/editor') return navigate(`/${location.search}${location.hash}`, undefined, true);
    if (path === '/user/settings' && location.hash === '#organizations')
        return navigate('/user/organizations' + location.search, undefined, true);
    if (path === '/user/settings') {
        history.replaceState(null, '', '/');
        await route();
        if (user) openSettings(account);
        else
            await signIn(async (verified) => {
                await route(true, verified);
                if (user) openSettings(account);
            });
        return;
    }
    const editor = isEditor(path);
    const home = path === '/';
    let target = root;
    if (editor && (!home || accountLoaded)) {
        shell(path);
        if (!home) target = root.querySelector('main.settings')!;
    }
    if (!home || (editor && !accountLoaded && !root.childElementCount))
        render(html`<p role="status">Loading…</p>`, target);
    try {
        if (home && accountLoaded && !refresh) return;
        if ((editor && (!accountLoaded || refresh)) || path === '/login') {
            accountLoaded = false;
            if (verified) setUser(verified);
            else await loadAccount(signal);
            signal.throwIfAborted();
        }
        if (!editor) {
            const { auth } = await import('@/site/routes/auth');
            signal.throwIfAborted();
            const page = await auth(path, signal, user !== null);
            if (!signal.aborted) render(html`<main class="settings auth">${page}</main>`, root);
            return;
        }
        if (user && !accountLoaded) {
            const rows = await read('/api/v1/me/organizations', zUserOrganizationMembership.array(), signal);
            signal.throwIfAborted();
            organizations = rows.map((row) => row.organization);
        }
        if (!accountLoaded) {
            accountLoaded = true;
            shell(path);
        }
        if (home) return;
        if (!user) {
            render(html`<button @click=${account.signIn}>Sign in</button>`, target);
            await signIn((verified) => route(true, verified));
            return;
        }
        const { settings } = await import('@/site/routes/settings');
        signal.throwIfAborted();
        const page = await settings(path, {
            showDirectory: (directory) => {
                if (!signal.aborted && sidebar.value) sidebar.value.model = { ...sidebar.value.model, directory };
            },
            createOrganization,
            user,
            organizations,
            signal,
            navigate: (href, options) => {
                if (signal.aborted) return;
                if (options?.refresh) accountLoaded = false;
                navigate(href);
            },
            refresh: async (scope) => {
                if (!signal.aborted) await route(scope === 'account');
            }
        });
        if (signal.aborted) return;
        render(page, target);
        document.title = `${target.querySelector('h1')?.textContent ?? 'Settings'} | LongLink`;
    } catch (error) {
        if (signal.aborted) return;
        accountLoaded = false;
        if (error instanceof ApiError && error.status === 401) setUser(null);
        if (editor) shell(path, home);
        if (!home)
            render(
                html`<p role="alert">${message(error)}</p>
                    <button @click=${() => route()}>Retry</button>`,
                target
            );
    }
}

root.addEventListener('unauthorized', () => {
    if (user) void route(true);
});
root.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
        return;
    const link = event.target instanceof Element && event.target.closest('a');
    if (!link || link.target || link.origin !== location.origin || !isEditor(link.pathname)) return;
    event.preventDefault();
    link.closest<HTMLElement>(':popover-open')?.hidePopover();
    navigate(link.href);
});
window.addEventListener('popstate', () => route());
void route();

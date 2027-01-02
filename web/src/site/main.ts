import { html, render } from 'lit';
import { keyed } from 'lit/directives/keyed.js';

import { api, ApiError, read } from '@/lib/api';
import { appearanceCacheKey, clearAppearanceCache } from '@/lib/appearance';
import { zCurrentUser, zUserOrganizationMembership } from '@/lib/generated/platform-api-v1/zod.gen';
import { navigation } from '@/site/layouts/navigation';
import type { Session } from '@/workbench/browser/session';
import '@/site/layouts/sidebar';
import '@/site/workspaces/workspaces';
import { createRef, ref } from 'lit/directives/ref.js';

import { organization } from '@/site/dialogs/organization';
import { signIn } from '@/site/dialogs/sign-in';
import { message } from '@/site/forms';
import type { EditorSidebar, SidebarModel } from '@/site/layouts/sidebar';
import type { WorkspaceHost, Workspaces } from '@/site/workspaces/workspaces';
import '@/site/index.css';
import '@vscode/codicons/dist/codicon.css';
import '@/site/editor.css';

const sidebar = createRef<EditorSidebar>();
const organizationDialog = createRef<HTMLDialogElement>();
const root = document.getElementById('root')!;
const account: Session['account'] = Object.assign(new EventTarget(), {
    signIn: () => void signIn(() => route(true)),
    signOut: async () => {
        if (
            root.querySelector<Workspaces>('x-workspaces')?.hasDirty &&
            !confirm('Sign out and close all editors? Unsaved changes may be lost.')
        )
            return;
        await api('/api/v1/auth/logout', 'POST');
        setUser(null);
        history.replaceState(null, '', '/');
        void route();
    }
});
type User = ReturnType<typeof zCurrentUser.parse>;
let user: User | null = null;
let organizations: SidebarModel['organizations'] = [];
let request: AbortController;
let accountLoaded = false;

function setUser(value: User | null) {
    if (!value) clearAppearanceCache();
    if (user?.id !== value?.id) organizations = [];
    user = value;
    const avatar = value && URL.parse(value.avatar);
    account.user = value
        ? { ...value, avatar: avatar && ['http:', 'https:'].includes(avatar.protocol) ? avatar.href : '' }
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

function shell(error = false) {
    const home = location.pathname === '/';
    const requested =
        location.pathname.match(/^\/orgs\/([^/]+)/)?.[1] ?? new URLSearchParams(location.search).get('organization');
    const choices = [{ id: '', name: 'Your account' }, ...organizations];
    const id = organizations.find((org) => org.id === requested)?.id ?? '';
    const groups = navigation(id, user, location, organizations);
    const host: WorkspaceHost = {
        home,
        account,
        groups,
        organizations: choices,
        organization: id,
        user: user?.id ?? '',
        navigate,
        connecting: location.hash === '#connect',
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
        route: `${user?.id ?? ''}:${location.href}`,
        signIn: account.signIn,
        signOut: account.signOut,
        create: () => organizationDialog.value?.showModal()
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

async function route(refresh = false) {
    request?.abort();
    request = new AbortController();
    const { signal } = request;
    const path = location.pathname.replace(/\/$/, '') || '/';
    if (path === '/editor') return navigate(`/${location.search}${location.hash}`, undefined, true);
    if (path === '/user/settings' && location.hash === '#organizations')
        return navigate('/user/organizations' + location.search, undefined, true);
    const editor = isEditor(path);
    const home = path === '/';
    let target = root;
    if (editor && (!home || accountLoaded)) {
        shell();
        if (!home) target = root.querySelector('main.settings')!;
    }
    if (!home || (editor && !accountLoaded && !root.childElementCount))
        render(html`<p role="status">Loading…</p>`, target);
    try {
        if (home && accountLoaded && !refresh) return;
        if (editor || path === '/login') {
            accountLoaded = false;
            await loadAccount(signal);
            signal.throwIfAborted();
        }
        if (!editor) {
            const { auth } = await import('@/site/routes/auth');
            signal.throwIfAborted();
            const page = await auth(path, signal, user !== null);
            if (!signal.aborted) render(html`<main class="settings auth">${page}</main>`, root);
            return;
        }
        if (user) {
            const rows = await read('/api/v1/me/organizations', zUserOrganizationMembership.array(), signal);
            signal.throwIfAborted();
            organizations = rows.map((row) => row.organization);
        }
        accountLoaded = true;
        shell();
        if (home) return;
        if (!user) {
            render(html`<button @click=${account.signIn}>Sign in</button>`, target);
            await signIn(() => route(true));
            return;
        }
        const { settings } = await import('@/site/routes/settings');
        signal.throwIfAborted();
        const page = await settings({
            user,
            organizations,
            signal,
            navigate: (href) => {
                if (!signal.aborted) navigate(href);
            },
            refresh: async () => {
                if (!signal.aborted) await route(true);
            }
        });
        if (signal.aborted) return;
        render(page, target);
        document.title = `${target.querySelector('h1')?.textContent ?? 'Settings'} | LongLink`;
    } catch (error) {
        if (signal.aborted) return;
        accountLoaded = false;
        if (error instanceof ApiError && error.status === 401) setUser(null);
        if (editor) shell(home);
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
    navigate(link.href);
});
window.addEventListener('popstate', () => route());
void route();

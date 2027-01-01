import { html, render } from 'lit';
import { keyed } from 'lit/directives/keyed.js';

import { api, ApiError, read } from '@/lib/api';
import { appearanceCacheKey, clearAppearanceCache } from '@/lib/appearance';
import {
    zCurrentUser,
    zOrganizationCreate,
    zUserOrganizationMembership
} from '@/lib/generated/platform-api-v1/zod.gen';
import { navigation } from '@/platform/layouts/navigation';
import type { Session } from '@/session';
import '@/platform/layouts/sidebar';
import '@/platform/workspaces/workspaces';
import { form, message } from '@/platform/forms';
import type { SidebarModel } from '@/platform/layouts/sidebar';
import type { WorkspaceHost, Workspaces } from '@/platform/workspaces/workspaces';
import '@/index.css';
import '@vscode/codicons/dist/codicon.css';
import '@/platform/editor.css';

const root = document.getElementById('root')!;
const account: Session['account'] = Object.assign(new EventTarget(), {
    signIn: () => void signIn(),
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

async function signIn() {
    const dialog = document.createElement('dialog');
    dialog.className =
        'group m-auto h-[min(900px,80dvh)] max-h-full w-[min(1400px,80vw)] max-w-full overflow-hidden rounded-lg border bg-background text-inherit shadow-xl open:flex open:flex-col data-maximized:h-[calc(100dvh-16px)] data-maximized:w-[calc(100vw-16px)]';
    dialog.setAttribute('aria-label', 'Sign in');
    const controller = new AbortController();
    const { signal } = controller;
    dialog.onclose = () => {
        controller.abort();
        dialog.remove();
    };
    render(
        html`<header
                class="flex h-[33px] shrink-0 items-center gap-2 bg-[light-dark(#e8e8e8,#505050)] pr-2 pl-4 text-xs font-semibold"
            >
                <span class="codicon codicon-account" aria-hidden="true"></span>
                Account
                <button
                    class="ml-auto grid size-8 cursor-pointer place-items-center rounded hover:bg-current/10"
                    aria-label="Maximize"
                    @click=${(event: MouseEvent) => {
                        const maximized = dialog.toggleAttribute('data-maximized');
                        (event.currentTarget as HTMLButtonElement).ariaLabel = maximized ? 'Restore' : 'Maximize';
                    }}
                >
                    <span class="codicon codicon-screen-full group-data-maximized:hidden!"></span>
                    <span class="codicon codicon-screen-normal group-[:not([data-maximized])]:hidden!"></span>
                </button>
                <button
                    class="grid size-8 cursor-pointer place-items-center rounded hover:bg-current/10"
                    aria-label="Close"
                    @click=${() => dialog.close()}
                >
                    <span class="codicon codicon-close"></span>
                </button>
            </header>
            <div class="flex flex-1 overflow-auto p-6">
                <div
                    class="settings m-auto w-full max-w-[360px] [&_h1]:text-[26px] [&_input]:bg-[light-dark(#eee,#3c3c3c)]"
                ></div>
            </div>`,
        dialog
    );
    const body = dialog.querySelector<HTMLElement>('.settings')!;
    document.body.append(dialog);
    dialog.showModal();
    const complete = async () => {
        if (!dialog.open) return;
        dialog.close();
        await route(true);
    };
    try {
        const { auth } = await import('@/platform/routes/auth');
        const content = await auth('/login', signal, false, complete);
        if (signal.aborted) return;
        render(content, body);
        body.querySelector('input')?.focus();
        window.addEventListener(
            'focus',
            async () => {
                try {
                    await read('/api/v1/me', zCurrentUser, signal);
                    await complete();
                } catch {}
            },
            { signal }
        );
    } catch {
        render(html`<p role="alert">Could not open sign in.</p>`, body);
    }
}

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
    const id = (requested === null ? organizations[0] : organizations.find((org) => org.id === requested))?.id ?? '';
    const groups = navigation(id, user, location);
    const address = typeof history.state === 'string' ? history.state : undefined;
    const host: WorkspaceHost = {
        home,
        account,
        groups,
        organizations,
        organization: id,
        user: user?.id ?? '',
        navigate,
        connecting: location.hash === '#connect',
        address,
        dismiss: () => navigate(location.pathname + location.search, undefined, true),
        showForm: (origin) => navigate(location.pathname + location.search + '#connect', origin)
    };
    const model: SidebarModel = {
        id,
        user,
        organizations,
        groups,
        navigate,
        route: `${user?.id ?? ''}:${location.href}`,
        signIn: account.signIn,
        signOut: account.signOut,
        create: () => root.querySelector('dialog')!.showModal()
    };
    render(
        html`<div class="editor-shell">
            <x-editor-sidebar .model=${model}></x-editor-sidebar>
            <div class="editor-content">
                ${error ? html`<button @click=${() => route()}>Unable to load account or organizations. Retry</button>` : null}
                <x-workspaces .host=${host}></x-workspaces>
                ${home ? null : html`<main data-editor-settings class="settings"></main>`}
                ${
                    user
                        ? keyed(
                              user.id,
                              html`<dialog
                                  class="settings"
                                  aria-label="Create organization"
                                  @close=${(event: Event) => (event.currentTarget as HTMLDialogElement).querySelector('form')?.reset()}
                              >
                                  <h2>Create organization</h2>
                                  ${form(
                                      html`<label
                                          >Name<input
                                              name="name"
                                              required
                                              maxlength=${zOrganizationCreate.shape.name.maxLength}
                                      /></label>`,
                                      async (data) => {
                                          await api('/api/v1/organizations', 'POST', {
                                              name: String(data.get('name')).trim()
                                          });
                                          root.querySelector('dialog')?.close();
                                          await route(true);
                                      },
                                      'Create'
                                  )}
                                  <button @click=${() => root.querySelector('dialog')?.close()}>Cancel</button>
                              </dialog>`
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
            const { auth } = await import('@/platform/routes/auth');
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
            render(html`<button @click=${signIn}>Sign in</button>`, target);
            await signIn();
            return;
        }
        const { settings } = await import('@/platform/routes/settings');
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

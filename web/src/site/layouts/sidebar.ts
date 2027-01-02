import * as dicebear from '@dicebear/core';
import glyphs from '@dicebear/styles/glyphs.json' with { type: 'json' };
import waves from '@dicebear/styles/waves.json' with { type: 'json' };
import { html, LitElement, nothing, type TemplateResult } from 'lit';
import { guard } from 'lit/directives/guard.js';
import { until } from 'lit/directives/until.js';

import { accountLinks, editorsPath } from '@/site/layouts/navigation';
import { people } from '@/site/routes/orgs/people';
import type { EditorList } from '@/site/workspaces/workspaces';
import type { NavigationGroup } from '@/workbench/browser/session';

const wavesStyle = new dicebear.Style(waves);
const glyphsStyle = new dicebear.Style(glyphs);

export function fallbackAvatar(name: string) {
    const avatar = new dicebear.Avatar(glyphsStyle, { seed: name.trim() });
    return avatar.toDataUri();
}

export interface SidebarModel {
    directory?: TemplateResult;
    id: string;
    href: string;
    groups: NavigationGroup[];
    organizations: { id: string; name: string }[];
    user: { id: string; name: string; email: string; avatar: string; administrator: boolean } | null;
    navigate(href: string): void;
    createOrganization(): void;
    settings(editorSettings?: () => void): void;
    signIn(): void;
    signOut(): Promise<void>;
}

export class EditorSidebar extends LitElement {
    static override properties = { model: { attribute: false }, connections: { attribute: false } };
    declare connections?: EditorList;
    declare model: SidebarModel;
    private open = '';
    private editorSettings?: () => void;
    private readonly dismissMenu = () => this.querySelector<HTMLElement>('#editor-account:popover-open')?.hidePopover();

    showMenu(settings: () => void) {
        const menu = this.querySelector<HTMLElement>('#editor-account');
        if (!menu) return;
        this.editorSettings = settings;
        menu.showPopover();
        menu.querySelector('a')?.focus();
        window.addEventListener('blur', this.dismissMenu);
    }
    private directory?: ReturnType<typeof people>;
    private request?: AbortController;

    private resetPeople() {
        this.request?.abort();
        this.directory = undefined;
    }

    override disconnectedCallback() {
        window.removeEventListener('blur', this.dismissMenu);
        this.resetPeople();
        super.disconnectedCallback();
    }

    private people() {
        if (!this.directory) {
            this.request = new AbortController();
            this.directory = people(this.model.id, this.request.signal, () => {
                this.resetPeople();
                this.requestUpdate();
            });
        }
        return until(this.directory, html`<p class="px-3 leading-8">Loading…</p>`);
    }
    private logout: 'idle' | 'pending' | 'failed' = 'idle';

    protected override createRenderRoot() {
        return this;
    }

    protected override willUpdate(changes: Map<PropertyKey, unknown>) {
        const before = changes.get('model') as SidebarModel | undefined;
        if (!changes.has('model')) return;
        this.resetPeople();
        if (before?.user?.email !== this.model.user?.email) this.logout = 'idle';
        if (before?.href === this.model.href && before.id === this.model.id && before.user?.id === this.model.user?.id)
            return;
        const url = new URL(this.model.href);
        const browsing = url.pathname.startsWith('/admin/') && !url.hash;
        this.open =
            !browsing && window.matchMedia('(max-width: 680px)').matches
                ? ''
                : url.pathname === '/user/organizations'
                  ? 'Organizations'
                  : (this.model.groups.find((group) => group.entries.some((entry) => entry.current))?.label ??
                    'Editors');
    }

    private switchOrganization(event: Event) {
        const select = event.currentTarget as HTMLSelectElement;
        this.model.navigate(editorsPath(select.value));
    }

    private follow(event: MouseEvent, href: string) {
        if (event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        (event.currentTarget as HTMLElement).closest<HTMLElement>('[popover]')?.hidePopover();
        this.model.navigate(href);
    }

    private async signOut() {
        if (this.logout === 'pending') return;
        this.logout = 'pending';
        this.requestUpdate();
        try {
            await this.model.signOut();
            this.logout = 'idle';
            this.requestUpdate();
        } catch {
            this.logout = 'failed';
            this.requestUpdate();
        }
    }

    private activity({ label, icon, entries }: NavigationGroup) {
        const open = this.open === label;
        return html`
            <button
                title=${label}
                aria-label=${label}
                aria-expanded=${String(open)}
                aria-controls="editor-options"
                @click=${() => {
                    const entry = entries[0];
                    if (entry?.href.startsWith('/admin/') && !entry.current) {
                        this.model.navigate(entry.href);
                        return;
                    }
                    this.open = open ? '' : label;
                    this.resetPeople();
                    this.requestUpdate();
                }}
            >
                <i aria-hidden="true" class="codicon codicon-${icon}"></i>
            </button>
        `;
    }

    private links(entries: NavigationGroup['entries']) {
        return entries.map(
            ({ label, icon, href, current }) => html`
                <a
                    href=${href}
                    aria-current=${current ? 'page' : nothing}
                    @click=${(event: MouseEvent) => this.follow(event, href)}
                    ><i aria-hidden="true" class="codicon codicon-${icon}"></i>${label}</a
                >
            `
        );
    }

    private avatar(name: string, src?: string) {
        return html`<span class="editor-avatar person" aria-hidden="true">
            ${guard([name], () => html`<img src=${fallbackAvatar(name)} alt="" />`)}
            ${
                src && /^https?:\/\//i.test(src)
                    ? html`<img
                          src=${src}
                          alt=""
                          referrerpolicy="no-referrer"
                          @error=${(event: Event) => ((event.currentTarget as HTMLImageElement).hidden = true)}
                          @load=${(event: Event) => ((event.currentTarget as HTMLImageElement).hidden = false)}
                      />`
                    : nothing
            }
        </span>`;
    }

    private profile() {
        const { user } = this.model;
        if (!user)
            return html`<button aria-label="Sign in" title="Sign in" @click=${this.model.signIn}>
                <i aria-hidden="true" class="codicon codicon-account"></i>
            </button>`;
        return html`
            <button title=${user.name} aria-label="Account" popovertarget="editor-account">
                ${this.avatar(user.name, user.avatar)}
            </button>
            <div
                id="editor-account"
                popover
                class="rounded-md border bg-popover p-1 text-popover-foreground shadow-lg"
                @beforetoggle=${(event: ToggleEvent) => {
                    if (event.newState === 'closed') {
                        this.editorSettings = undefined;
                        window.removeEventListener('blur', this.dismissMenu);
                    }
                }}
            >
                <div class="mb-1 border-b px-3 py-2">
                    <div class="truncate font-medium">${user.name}</div>
                    <div class="truncate text-xs text-muted-foreground">${user.email}</div>
                </div>
                <div class="mb-1 border-b pb-1">
                    ${this.links(accountLinks(new URL(this.model.href).pathname, user.administrator))}
                    <button
                        @click=${(event: MouseEvent) => {
                            const editorSettings = this.editorSettings;
                            (event.currentTarget as HTMLElement).closest<HTMLElement>('[popover]')?.hidePopover();
                            this.model.settings(editorSettings);
                        }}
                    >
                        <i aria-hidden="true" class="codicon codicon-settings-gear"></i>Settings
                    </button>
                </div>
                ${this.logout === 'failed' ? html`<p role="alert" class="px-3 text-destructive">Sign out failed. Please try again.</p>` : nothing}
                <button ?disabled=${this.logout === 'pending'} @click=${this.signOut}>
                    <i aria-hidden="true" class="codicon codicon-sign-out"></i>
                    ${this.logout === 'pending' ? 'Signing out…' : this.logout === 'failed' ? 'Retry sign out' : 'Sign out'}
                </button>
            </div>
        `;
    }

    private organizationAvatar(name: string) {
        return guard([name], () => {
            const avatar = new dicebear.Avatar(wavesStyle, { seed: name.trim() });
            return html`<span class="editor-avatar"><img src=${avatar.toDataUri()} alt="" /></span>`;
        });
    }

    private switcherAvatar(id: string, name: string) {
        const { user } = this.model;
        return id ? this.organizationAvatar(name) : this.avatar(user?.name || name, user?.avatar);
    }

    private options(group: NavigationGroup) {
        if (group.entries[0]?.href.startsWith('/admin/'))
            return this.model.directory ?? html`<p class="px-3 leading-8">${group.label}</p>`;
        if (group.label === 'People') return this.people();
        if (group.label === 'Editors') {
            const [overview, connect] = group.entries;
            const connections = this.connections;
            return html`
                <div class="flex h-8 items-center justify-between font-medium">
                    <a
                        aria-label=${overview.label}
                        href=${overview.href}
                        @click=${(event: MouseEvent) => this.follow(event, overview.href)}
                        >Editors</a
                    >
                    <span
                        ><a
                            title=${connect.label}
                            aria-label=${connect.label}
                            href=${connect.href}
                            @click=${(event: MouseEvent) => this.follow(event, connect.href)}
                        >
                            <i class="codicon codicon-add" aria-hidden="true"></i> </a
                    ></span>
                </div>
                ${
                    connections?.editors.length
                        ? connections.editors.map(
                              ({ name, origin, online }) =>
                                  html` <button
                                      title=${origin}
                                      aria-label=${`${name} ${new URL(origin).host} ${online ? 'Connected' : 'Offline'}`}
                                      @click=${() => connections.select(origin)}
                                  >
                                      <i
                                          aria-hidden="true"
                                          class="codicon codicon-${online === false ? 'debug-disconnect' : 'vm'}"
                                      ></i>
                                      <span class="truncate">${name}</span>
                                  </button>`
                          )
                        : html`<p class="px-3 py-2 text-muted-foreground">No open editors</p>`
                }
            `;
        }
        if (group.label !== 'Organizations')
            return html`<div class="px-3 leading-8 font-medium">${group.label}</div>
                ${this.links(group.entries)}`;
        return html`
            <div class="flex items-center justify-between pl-3 leading-8 font-medium">
                Organizations
                <span
                    ><button
                        title="Create organization"
                        aria-label="Create organization"
                        @click=${this.model.createOrganization}
                    >
                        <i class="codicon codicon-add" aria-hidden="true"></i></button
                ></span>
            </div>
            ${
                group.entries.length
                    ? group.entries.map(
                          ({ label, href }) =>
                              html` <a
                                  class="organization-row"
                                  href=${href}
                                  @click=${(event: MouseEvent) => this.follow(event, href)}
                              >
                                  ${this.organizationAvatar(label)}<span class="truncate">${label}</span>
                              </a>`
                      )
                    : html`<p class="px-3 py-2 text-muted-foreground">No organizations</p>`
            }
        `;
    }

    private switcher() {
        const { id, user, organizations } = this.model;
        const name = organizations.find((org) => org.id === id)?.name ?? 'Your account';
        return html`
            <label class="relative flex items-center gap-2 overflow-hidden border-b" title=${name}>
                ${this.switcherAvatar(id, name)}
                <span class="min-w-0 flex-1">
                    <span class="block truncate">${name}</span>
                    <small class="block text-xs text-muted-foreground">${id ? 'Organization' : 'Personal'}</small>
                </span>
                ${
                    user
                        ? html`<svg
                              aria-hidden="true"
                              width="16"
                              height="16"
                              viewBox="0 0 16 16"
                              fill="none"
                              stroke="currentColor"
                              stroke-width="1.5"
                              stroke-linecap="round"
                              stroke-linejoin="round"
                          >
                              <path d="m5 6 3-3 3 3m-6 4 3 3 3-3" />
                          </svg>`
                        : nothing
                }
                <select
                    class="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
                    aria-label="Switch organization"
                    ?disabled=${!user}
                    @change=${this.switchOrganization}
                >
                    ${organizations.map(
                        (org) =>
                            html`<option value=${org.id} .selected=${org.id === id}>
                                ${this.switcherAvatar(org.id, org.name)}<span class="truncate">${org.name}</span>
                            </option>`
                    )}
                </select>
            </label>
        `;
    }

    override render() {
        const { groups } = this.model;
        const active = groups.find((group) => group.label === this.open);
        const path = new URL(this.model.href).pathname;
        return html`
            ${path.startsWith('/admin/') ? nothing : this.switcher()}
            <nav aria-label="Activity bar" class="editor-activities flex min-h-0 flex-col overflow-auto">
                ${groups.map((group) => this.activity(group))}
                <div class="mt-auto">${this.profile()}</div>
            </nav>
            <nav id="editor-options" aria-label="Editor options" ?hidden=${!active}>
                ${active ? this.options(active) : nothing}
            </nav>
        `;
    }
}

customElements.define('x-editor-sidebar', EditorSidebar);

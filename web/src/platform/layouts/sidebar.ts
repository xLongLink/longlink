import { html, LitElement, nothing } from 'lit';

import { editorsPath } from '@/platform/layouts/navigation';
import type { NavigationGroup } from '@/session';

export interface SidebarModel {
    id: string;
    route: string;
    groups: NavigationGroup[];
    organizations: { id: string; name: string }[];
    user?: { name: string; email: string; avatar: string } | null;
    navigate(href: string): void;
    create(): void;
    signOut(): Promise<void>;
}

class EditorSidebar extends LitElement {
    static properties = { model: { attribute: false } };
    declare model: SidebarModel;
    private open = '';
    private logout: 'idle' | 'pending' | 'failed' = 'idle';

    protected createRenderRoot() {
        return this;
    }

    protected willUpdate(changes: Map<PropertyKey, unknown>) {
        const before = changes.get('model') as SidebarModel | undefined;
        if (!changes.has('model')) return;
        if (before?.user?.email !== this.model.user?.email) this.logout = 'idle';
        if (before?.route === this.model.route && before.id === this.model.id) return;
        this.open = window.matchMedia('(max-width: 680px)').matches
            ? ''
            : (this.model.groups.find((group) => group.entries.some((entry) => entry.current))?.label ?? 'Editors');
    }

    private switchOrganization(event: Event) {
        const select = event.currentTarget as HTMLSelectElement;
        const value = select.value;
        select.value = this.model.id;
        if (value === 'create') return this.model.create();
        this.model.navigate(
            value === 'manage'
                ? `/editor/user/organizations?organization=${encodeURIComponent(this.model.id)}`
                : editorsPath(value)
        );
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
        } catch {
            this.logout = 'failed';
            this.requestUpdate();
        }
    }

    private activity({ label, icon }: NavigationGroup) {
        const open = this.open === label;
        return html`
            <button
                title=${label}
                aria-label=${label}
                aria-expanded=${String(open)}
                aria-controls="editor-options"
                @click=${() => {
                    this.open = open ? '' : label;
                    this.requestUpdate();
                }}
            >
                <i aria-hidden="true" class="codicon codicon-${icon}"></i>
            </button>
        `;
    }

    private links(group: NavigationGroup) {
        return group.entries.map(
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
        const initials = name
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((word) => word[0])
            .join('')
            .toUpperCase();
        return html`<span class="editor-avatar" aria-hidden="true">
            ${initials}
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
        const { user, groups } = this.model;
        if (!user)
            return html`<a aria-label="Sign in" title="Sign in" href="/login"
                ><i aria-hidden="true" class="codicon codicon-account"></i
            ></a>`;
        return html`
            <button title=${user.name} aria-label="Account" popovertarget="editor-account">
                ${this.avatar(user.name, user.avatar)}
            </button>
            <div id="editor-account" popover class="rounded-md border bg-popover p-1 text-popover-foreground shadow-lg">
                <div class="mb-1 border-b px-3 py-2">
                    <div class="truncate font-medium">${user.name}</div>
                    <div class="truncate text-xs text-muted-foreground">${user.email}</div>
                </div>
                ${groups
                    .filter((group) => group.label === 'Personal settings' || group.label === 'Administration')
                    .map((group) => html`<div class="mb-1 border-b pb-1">${this.links(group)}</div>`)}
                <a href="https://github.com/xLongLink/longlink/tree/main/docs" target="_blank" rel="noopener noreferrer"
                    ><i aria-hidden="true" class="codicon codicon-book"></i>Documentation</a
                >
                ${this.logout === 'failed' ? html`<p role="alert" class="px-3 text-destructive">Sign out failed. Please try again.</p>` : nothing}
                <button ?disabled=${this.logout === 'pending'} @click=${this.signOut}>
                    <i aria-hidden="true" class="codicon codicon-sign-out"></i>
                    ${this.logout === 'pending' ? 'Signing out…' : this.logout === 'failed' ? 'Retry sign out' : 'Sign out'}
                </button>
            </div>
        `;
    }

    render() {
        const { id, user, organizations, groups } = this.model;
        const active = groups.find((group) => group.label === this.open);
        const name = organizations.find((org) => org.id === id)?.name ?? 'This device';
        return html`
            <label class="relative flex items-center gap-2 overflow-hidden border-b" title=${name}>
                ${this.avatar(name)}
                <span class="min-w-0 flex-1">
                    <span class="block truncate">${name}</span>
                    <small class="block text-xs text-muted-foreground">${id ? 'Organization' : 'Local'}</small>
                </span>
                ${user ? html`<i aria-hidden="true" class="codicon codicon-chevron-down"></i>` : nothing}
                <select
                    class="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
                    aria-label="Switch organization"
                    ?disabled=${!user}
                    @change=${this.switchOrganization}
                >
                    ${organizations.map((org) => html`<option value=${org.id} .selected=${org.id === id}>${org.name}</option>`)}
                    <option value="" .selected=${!id}>This device</option>
                    <option value="manage">Manage organizations…</option>
                    <option value="create">Create organization…</option>
                </select>
            </label>
            <nav aria-label="Activity bar" class="editor-activities flex min-h-0 flex-col overflow-auto">
                ${groups.map((group) => this.activity(group))}
                <div class="mt-auto">${this.profile()}</div>
            </nav>
            <nav id="editor-options" aria-label="Editor options" ?hidden=${!active}>
                <div class="px-3 leading-8 font-medium">${active?.label}</div>
                ${active ? this.links(active) : nothing}
            </nav>
        `;
    }
}

customElements.define('x-editor-sidebar', EditorSidebar);

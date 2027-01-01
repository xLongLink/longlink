import { html, LitElement } from 'lit';

import type { NavigationGroup } from '@/session';

import { editorsPath } from './navigation';

export interface SidebarModel {
    id: string;
    route: string;
    groups: NavigationGroup[];
    organizations: { id: string; name: string }[];
    user?: { name: string; email: string } | null;
    navigate(href: string): void;
    create(): void;
    signOut(): Promise<void>;
}

class EditorSidebar extends LitElement {
    static properties = { model: { attribute: false } };
    declare model: SidebarModel;
    private open = '';
    private expanded = false;
    private logout: 'idle' | 'pending' | 'failed' = 'idle';

    protected createRenderRoot() {
        return this;
    }

    protected willUpdate(changes: Map<PropertyKey, unknown>) {
        const before = changes.get('model') as SidebarModel | undefined;
        if (!changes.has('model')) return;
        if (before?.user?.email !== this.model.user?.email) this.logout = 'idle';
        if (before?.route === this.model.route && before.id === this.model.id) return;
        this.expanded = false;
        this.open = this.model.groups.find((group) => group.entries.some((entry) => entry.current))?.label ?? 'Editors';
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

    private group({ label, entries }: NavigationGroup, index: number) {
        const open = this.open === label;
        const id = `editor-options-${index}`;
        return html`
            <button
                aria-label=${label}
                aria-expanded=${String(open)}
                aria-controls=${id}
                class="flex w-full cursor-pointer items-center gap-1 px-2 py-2 text-left font-medium hover:bg-muted"
                @click=${() => {
                    this.open = open ? '' : label;
                    this.requestUpdate();
                }}
            >
                <i aria-hidden="true" class="codicon codicon-chevron-${open ? 'down' : 'right'}"></i>${label}
            </button>
            <div id=${id} ?hidden=${!open}>
                ${
                    open &&
                    entries.map(
                        ({ label, icon, href, current }) =>
                            html`<a
                                class="flex items-center gap-2 py-1 pr-2 pl-7 hover:bg-muted aria-[current=page]:bg-accent"
                                aria-current=${current ? 'page' : 'false'}
                                href=${href}
                                @click=${(event: MouseEvent) => this.follow(event, href)}
                                ><i aria-hidden="true" class="codicon codicon-${icon}"></i>${label}</a
                            >`
                    )
                }
            </div>
        `;
    }

    private profile() {
        const { user } = this.model;
        if (!user)
            return html`<a class="flex items-center gap-2" href="/login"
                ><i aria-hidden="true" class="codicon codicon-account"></i>Sign in</a
            >`;
        return html`
            <div class="truncate font-medium">${user.name}</div>
            <div class="truncate text-xs text-muted-foreground">${user.email}</div>
            ${this.logout === 'failed' ? html`<p role="alert" class="text-destructive">Sign out failed. Please try again.</p>` : null}
            <div class="mt-2 flex flex-wrap justify-between gap-2">
                <a href="/docs/" target="_blank" rel="noopener noreferrer">Documentation</a>
                <button class="cursor-pointer" ?disabled=${this.logout === 'pending'} @click=${this.signOut}>
                    ${this.logout === 'pending' ? 'Signing out…' : this.logout === 'failed' ? 'Retry sign out' : 'Sign out'}
                </button>
            </div>
        `;
    }

    render() {
        const { id, user, organizations, groups } = this.model;
        return html`
            <button
                class="editor-toggle cursor-pointer"
                aria-label="Navigation"
                aria-controls="editor-navigation"
                aria-expanded=${String(this.expanded)}
                @click=${() => {
                    this.expanded = !this.expanded;
                    this.requestUpdate();
                }}
            >
                <i aria-hidden="true" class="codicon codicon-menu"></i>
            </button>
            <aside id="editor-navigation" class="flex min-h-0 flex-1 flex-col">
                <div class="border-b p-3">
                    <select
                        class="w-full cursor-pointer rounded border bg-background p-2"
                        aria-label="Switch organization"
                        ?disabled=${!user}
                        @change=${this.switchOrganization}
                    >
                        ${organizations.map((org) => html`<option value=${org.id} .selected=${org.id === id}>${org.name}</option>`)}
                        <option value="" .selected=${!id}>This device</option>
                        <option value="manage">Manage organizations…</option>
                        <option value="create">Create organization…</option>
                    </select>
                </div>
                <nav aria-label="Editor options" class="flex-1 overflow-auto py-1">
                    ${groups.map((group, index) => this.group(group, index))}
                </nav>
                <div class="border-t p-3">${this.profile()}</div>
            </aside>
        `;
    }
}

customElements.define('x-editor-sidebar', EditorSidebar);

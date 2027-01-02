import { html, LitElement } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { repeat } from 'lit/directives/repeat.js';

import { editorsPath } from '@/site/layouts/navigation';
import { discover } from '@/site/workspaces/discovery';
import type { NavigationGroup, Project, Session } from '@/workbench/browser/session';

import '@/site/dialogs/connection';
import type { ConnectionFormModel } from '@/site/dialogs/connection';
import '@/site/workspaces/viewer';
import { recentServers, saveServers } from '@/site/workspaces/recent-servers';
import { Workspace } from '@/site/workspaces/workspace';

export interface EditorList {
    editors: { name: string; origin: string; online?: boolean }[];
    select(origin: string): void;
}

export interface WorkspaceHost {
    home: boolean;
    connecting: boolean;
    organization: string;
    organizations: { id: string; name: string }[];
    groups: NavigationGroup[];
    account: Session['account'];
    user: string;
    showEditors(model: EditorList): void;
    dismiss(): void;
    navigate(href: string): void;
}

export class Workspaces extends LitElement {
    static override properties = { host: { attribute: false } };
    declare host: WorkspaceHost;
    private editors = new Map<string, Workspace>();
    private owner = '';
    private active?: Workspace;
    private recent = recentServers();
    private error = '';

    get hasDirty() {
        return [...this.editors.values()].some((editor) => editor.hasDirty?.());
    }

    protected override willUpdate(changes: Map<PropertyKey, unknown>) {
        if (!changes.has('host')) return;
        const { account, groups, organizations, user } = this.host;
        if (user !== this.owner) {
            for (const editor of this.editors.values()) editor.dispose();
            this.editors.clear();
            this.active = undefined;
            this.error = '';
            this.owner = user;
        }
        account.navigation = {
            groups,
            organizations: organizations.map((org) => ({ name: org.name, href: editorsPath(org.id) })),
            open: (href) => {
                this.select();
                this.host.navigate(href);
            }
        };
    }

    protected override createRenderRoot() {
        return this;
    }

    override disconnectedCallback() {
        delete this.host.account.navigation;
        for (const editor of this.editors.values()) editor.dispose();
        super.disconnectedCallback();
    }

    private visible(editor: Workspace) {
        const owner = this.host.organizations.find((org) => org.id === editor.organization);
        return (owner?.id ?? '') === this.host.organization;
    }

    private select(editor?: Workspace) {
        this.active = editor;
        this.error = '';
        this.requestUpdate();
    }

    private async connect(origin: string, secret: string, signal: AbortSignal) {
        let editor = this.editors.get(origin);
        if (editor && !this.visible(editor)) {
            throw new Error(
                'This server is already open in another organization. Switch organizations to return to it.'
            );
        }
        if (!editor) {
            const workspace = await discover(origin, secret, signal);
            if (signal.aborted) return;
            editor = this.open({ origin, secret, workspace });
            this.editors.set(origin, editor);
            if (!this.recent.includes(origin)) {
                this.recent.push(origin);
                saveServers(this.recent);
            }
        }
        this.select(editor);
        this.host.dismiss();
    }

    private open(project: Project) {
        const close = (message = '') => {
            if (this.editors.get(project.origin) !== editor) return;
            editor.dispose();
            this.editors.delete(project.origin);
            if (this.active === editor) this.active = undefined;
            this.error = message;
            this.requestUpdate();
        };
        const session: Session = {
            project,
            account: this.host.account,
            projects: () => this.select(),
            connected: (online) => {
                editor.online = online;
                this.requestUpdate();
            },
            close: () => {
                if (confirm(`Close ${project.workspace.name}? Unsaved edits will be lost.`)) close();
                this.host.showEditors({
                    editors: this.visibleEditors,
                    select: (origin) => {
                        const editor = this.editors.get(origin);
                        if (!editor || !this.visible(editor)) return;
                        this.select(editor);
                        if (!this.host.home || this.host.connecting)
                            this.host.navigate(editorsPath(this.host.organization));
                    }
                });
            }
        };
        const editor = new Workspace(this.host.organization, session, () => this.requestUpdate(), close);
        return editor;
    }

    private get current() {
        return this.host.home && this.host.user && !this.host.connecting && this.active && this.visible(this.active)
            ? this.active
            : undefined;
    }

    protected override updated() {
        const current = this.current;
        if (this.host.home)
            document.title = `${this.host.user ? (current?.frame.title ?? 'Connected editors') : 'Document viewer'} | LongLink`;
        for (const editor of this.editors.values()) {
            const visible = editor === current && editor.ready;
            if (visible && !editor.frame.hidden) continue;
            editor.frame.hidden = !visible;
            if (visible) editor.frame.contentWindow?.focus();
        }
    }

    private get visibleEditors() {
        return [...this.editors.values()]
            .filter((editor) => this.visible(editor))
            .map(({ project, online }) => ({ name: project.workspace.name, origin: project.origin, online }));
    }

    private connection() {
        const { user, organization, connecting, dismiss } = this.host;
        if (!connecting)
            return this.error ? html`<p role="alert" class="p-4 text-destructive">${this.error}</p>` : null;
        const model: ConnectionFormModel = {
            connect: this.connect.bind(this),
            cancel: dismiss,
            recent: this.recent.filter((origin) => !this.editors.has(origin)),
            forget: (origin: string) => {
                this.recent = this.recent.filter((value) => value !== origin);
                saveServers(this.recent);
                this.requestUpdate();
            }
        };
        return keyed(`${user}:${organization}`, html`<x-connection-form .model=${model}></x-connection-form>`);
    }

    override render() {
        const current = this.current;
        return html`
            ${this.host.home && !this.host.user ? html`<x-document-viewer .signIn=${this.host.account.signIn}></x-document-viewer>` : null}
            ${this.host.home && this.host.user && !current ? this.connection() : null}
            ${current && !current.ready ? html`<main data-editor-settings role="status">Opening…</main>` : null}
            ${repeat(
                this.editors.values(),
                (editor) => editor,
                (editor) => editor.frame
            )}
        `;
    }
}

customElements.define('x-workspaces', Workspaces);

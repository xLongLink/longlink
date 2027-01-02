import { html, LitElement } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { repeat } from 'lit/directives/repeat.js';

import { editorsPath } from '@/site/layouts/navigation';
import { discover } from '@/site/workspaces/discovery';
import type { Project, SampleSession, Session } from '@/workbench/browser/session';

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
    viewer: boolean;
    organization: string;
    organizations: { id: string; name: string }[];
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
    private active?: Workspace;
    private sample?: Workspace<SampleSession>;
    private recent = recentServers();
    private error = '';

    get hasDirty() {
        return [...this.editors.values()].some((editor) => editor.hasDirty?.());
    }

    protected override willUpdate(changes: Map<PropertyKey, unknown>) {
        if (!changes.has('host')) return;
        const { user } = this.host;
        const previous = changes.get('host') as WorkspaceHost | undefined;
        if (user !== previous?.user) {
            for (const editor of this.editors.values()) editor.dispose();
            this.editors.clear();
            this.active = undefined;
            this.error = '';
        }
        if (!this.host.home) this.active = undefined;
        if (user || !this.host.home || this.host.viewer) {
            this.sample?.dispose();
            this.sample = undefined;
        } else if (!this.sample) {
            this.sample = new Workspace(
                '',
                { account: this.host.account, openViewer: () => window.open('/#viewer', '_blank', 'noopener') },
                () => this.requestUpdate(),
                () => this.host.navigate('/#viewer')
            );
        }
    }

    protected override createRenderRoot() {
        return this;
    }

    override disconnectedCallback() {
        this.sample?.dispose();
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

    private async connect(origin: string, secret: string, signal: AbortSignal, renew?: Project['renew']) {
        let editor = this.editors.get(origin);
        if (editor && !this.visible(editor)) {
            throw new Error(
                'This server is already open in another organization. Switch organizations to return to it.'
            );
        }
        if (!editor) {
            const workspace = await discover(origin, secret, signal);
            if (signal.aborted) return;
            editor = this.open({ origin, secret, workspace, renew });
            this.editors.set(origin, editor);
            if (!renew && !this.recent.includes(origin)) {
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
        this.host.showEditors({
            editors: this.visibleEditors,
            select: (origin) => {
                const editor = this.editors.get(origin);
                if (!editor || !this.visible(editor)) return;
                this.select(editor);
                if (!this.host.home || this.host.connecting) this.host.navigate(editorsPath(this.host.organization));
            }
        });
        const current = this.current;
        if (this.host.home)
            document.title = `${current?.frame.title ?? this.sample?.frame.title ?? (this.host.user ? 'Connected editors' : 'Document viewer')} | LongLink`;
        if (this.sample) this.sample.frame.hidden = !this.sample.ready;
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
            .map(({ session: { project }, online }) => ({
                name: project.workspace.name,
                origin: project.origin,
                online
            }));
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
            ${this.sample?.frame}
            ${this.host.home && !this.host.user && this.host.viewer ? html`<x-document-viewer .signIn=${this.host.account.signIn}></x-document-viewer>` : null}
            ${this.host.home && this.host.user && !current ? this.connection() : null}
            ${
                (current && !current.ready) || (this.sample && !this.sample.ready)
                    ? html`<div
                          data-workspace-loading
                          class="fixed inset-0 z-10 grid place-items-center bg-background"
                          role="status"
                          aria-label="Loading LongLink"
                      >
                          <span class="size-20 bg-current"></span>
                      </div>`
                    : null
            }
            ${repeat(
                this.editors.values(),
                (editor) => editor,
                (editor) => editor.frame
            )}
        `;
    }
}

customElements.define('x-workspaces', Workspaces);

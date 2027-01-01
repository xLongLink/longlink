import { html, LitElement } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { repeat } from 'lit/directives/repeat.js';

import { discover } from '@/discovery';
import type { NavigationGroup, Project, Session } from '@/session';

import { editorsPath } from '../layouts/navigation';

import './connection-form';
import type { ConnectionFormModel } from './connection-form';
import './launcher';
import type { LauncherModel } from './launcher';
import { recentServers, saveServers } from './recent-servers';
import { installed, type Membership, workspaceSolutions } from './solutions';
import { Workspace } from './workspace';

export interface WorkspaceHost {
    home: boolean;
    connecting: boolean;
    address?: string;
    membership?: Membership;
    organizations: { id: string; name: string }[];
    groups: NavigationGroup[];
    account: Session['account'];
    user: string;
    create(workspace: string, created: (id: string) => void): void;
    showForm(origin?: string): void;
    dismiss(): void;
    navigate(href: string): void;
    solutions(): Promise<{ id: string; name: string }[]>;
}

class Workspaces extends LitElement {
    static properties = { host: { attribute: false } };
    declare host: WorkspaceHost;
    private editors = new Map<string, Workspace>();
    private active?: Workspace;
    private recent = recentServers();
    private error = '';
    protected willUpdate(changes: Map<PropertyKey, unknown>) {
        if (!changes.has('host')) return;
        const { account, groups, organizations } = this.host;
        account.navigation = {
            groups,
            organizations: [...organizations, { id: '', name: 'This device' }].map((org) => ({
                name: org.name,
                href: editorsPath(org.id)
            })),
            open: (href) => {
                this.select();
                this.host.navigate(href);
            }
        };
    }

    protected createRenderRoot() {
        return this;
    }

    disconnectedCallback() {
        delete this.host.account.navigation;
        for (const editor of this.editors.values()) editor.dispose();
        super.disconnectedCallback();
    }

    private get organization() {
        return this.host.membership?.organization.id ?? '';
    }

    private visible(editor: Workspace) {
        const owner = this.host.organizations.find((org) => org.id === editor.organization);
        return (owner?.id ?? '') === this.organization;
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
        const { account, user, membership } = this.host;
        const close = (message = '') => {
            if (this.editors.get(project.origin) !== editor) return;
            editor.dispose();
            this.editors.delete(project.origin);
            if (this.active === editor) this.active = undefined;
            this.error = message;
            this.requestUpdate();
        };
        const create = (created: (id: string) => void) => {
            if (this.current === editor && this.host.user === user && this.organization === editor.organization) {
                this.host.create(project.workspace.name, created);
            }
        };
        const session: Session = {
            project,
            account,
            projects: () => this.select(),
            connected: (online) => {
                editor.online = online;
                this.requestUpdate();
            },
            close: () => {
                if (confirm(`Close ${project.workspace.name}? Unsaved edits will be lost.`)) close();
            },
            solutions: user && membership ? workspaceSolutions(user, membership, project, create) : undefined
        };
        const editor = new Workspace(this.organization, session, () => this.requestUpdate(), close);
        return editor;
    }

    private get current() {
        return this.host.home && !this.host.connecting && this.active && this.visible(this.active)
            ? this.active
            : undefined;
    }

    protected updated() {
        const current = this.current;
        if (this.host.home) document.title = `${current?.frame.title ?? 'Connected editors'} | LongLink`;
        for (const editor of this.editors.values()) {
            const visible = editor === current && editor.ready;
            if (visible && !editor.frame.hidden) continue;
            editor.frame.hidden = !visible;
            if (visible) editor.frame.contentWindow?.focus();
        }
    }

    private launcher() {
        const { user, address, connecting, dismiss, navigate, solutions } = this.host;
        const scope = `${user}:${this.organization}`;
        if (connecting) {
            const form: ConnectionFormModel = { address, connect: this.connect.bind(this), cancel: dismiss };
            return keyed(scope, html`<x-connection-form .model=${form}></x-connection-form>`);
        }
        const editors = [...this.editors.values()]
            .filter((editor) => this.visible(editor))
            .map(({ project, online }) => ({
                name: project.workspace.name,
                origin: project.origin,
                online,
                ids: installed(user, this.organization, project)
            }));
        const model: LauncherModel = {
            editors,
            navigate,
            solutions,
            organization: this.organization,
            error: this.error,
            recent: this.recent.filter((origin) => !this.editors.has(origin)),
            select: (origin: string) => this.select(this.editors.get(origin)),
            showForm: (origin?: string) => {
                this.error = '';
                this.host.showForm(origin);
            },
            forget: (origin: string) => {
                this.recent = this.recent.filter((value) => value !== origin);
                saveServers(this.recent);
                this.requestUpdate();
            }
        };
        return keyed(scope, html`<x-workspace-launcher .model=${model}></x-workspace-launcher>`);
    }

    render() {
        const current = this.current;
        return html`
            ${this.host.home && !current ? html`<main data-editor-settings>${this.launcher()}</main>` : null}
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

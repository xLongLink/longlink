import { html, LitElement } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { repeat } from 'lit/directives/repeat.js';

import { discover } from '@/discovery';
import { editorsPath } from '@/platform/layouts/navigation';
import type { NavigationGroup, Project, Session, WorkspaceWindow } from '@/session';

import '@/platform/workspaces/connection-form';
import type { ConnectionFormModel } from '@/platform/workspaces/connection-form';
import '@/platform/workspaces/launcher';
import type { LauncherModel } from '@/platform/workspaces/launcher';
import { recentServers, saveServers } from '@/platform/workspaces/recent-servers';
import { Workspace } from '@/platform/workspaces/workspace';

export interface WorkspaceHost {
    home: boolean;
    untitled: boolean;
    connecting: boolean;
    address?: string;
    organization: string;
    organizations: { id: string; name: string }[];
    groups: NavigationGroup[];
    account: Session['account'];
    user: string;
    showForm(origin?: string): void;
    dismiss(): void;
    navigate(href: string): void;
}

class Workspaces extends LitElement {
    static properties = { host: { attribute: false } };
    declare host: WorkspaceHost;
    private editors = new Map<string, Workspace>();
    private owner = '';
    private active?: Workspace;
    private draft?: HTMLIFrameElement;
    private readDraft?: () => string | undefined;
    private draftFailed = false;
    private recent = recentServers();
    private error = '';
    protected willUpdate(changes: Map<PropertyKey, unknown>) {
        if (!changes.has('host')) return;
        const { account, groups, organizations, user } = this.host;
        if (user && user !== this.owner) {
            for (const editor of this.editors.values()) editor.dispose();
            this.editors.clear();
            this.active = undefined;
            this.error = '';
            this.owner = user;
        }
        if (this.showDraft && !this.draft) {
            const frame = document.createElement('iframe');
            frame.title = 'Untitled editor';
            frame.dataset.workspace = '';
            frame.src = '/editor/workspace.html';
            frame.onload = async () => {
                const target: WorkspaceWindow | null = frame.contentWindow;
                try {
                    if (!target?.startWorkspace) throw new Error('Unable to open editor');
                    await target.startWorkspace({
                        account,
                        projects: () => {
                            this.select();
                            this.host.dismiss();
                        },
                        onReady: ({ readDraft }) => {
                            this.readDraft = readDraft;
                        }
                    });
                } catch {
                    this.draftFailed = true;
                    this.requestUpdate();
                }
            };
            this.draft = frame;
        }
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
            }
        };
        const editor = new Workspace(this.host.organization, session, () => this.requestUpdate(), close);
        return editor;
    }

    private get current() {
        return this.host.home && !this.showDraft && !this.host.connecting && this.active && this.visible(this.active)
            ? this.active
            : undefined;
    }

    private get showDraft() {
        return this.host.home && (this.host.untitled || !this.host.user);
    }

    protected updated() {
        const current = this.current;
        if (this.draft) {
            this.draft.hidden = !this.showDraft || this.draftFailed;
            if (!this.draft.hidden) this.draft.contentWindow?.focus();
        }
        if (this.host.home)
            document.title = `${this.showDraft ? 'Untitled' : (current?.frame.title ?? 'Connected editors')} | LongLink`;
        for (const editor of this.editors.values()) {
            const visible = editor === current && editor.ready;
            if (visible && !editor.frame.hidden) continue;
            editor.frame.hidden = !visible;
            if (visible) editor.frame.contentWindow?.focus();
        }
    }

    private launcher() {
        const { user, organization, address, connecting, dismiss } = this.host;
        if (user && connecting) {
            const form: ConnectionFormModel = { address, connect: this.connect.bind(this), cancel: dismiss };
            return keyed(`${user}:${organization}`, html`<x-connection-form .model=${form}></x-connection-form>`);
        }
        const draft = this.readDraft?.();
        const editors = [...this.editors.values()]
            .filter((editor) => this.visible(editor))
            .map((editor) => {
                const { project, online, openDraft } = editor;
                const entry = { name: project.workspace.name, origin: project.origin, online };
                if (!draft || !openDraft || !online) return entry;
                const copy = async () => {
                    this.select(editor);
                    try {
                        await openDraft(draft);
                    } catch {
                        this.select();
                        this.error = 'Could not open a copy. Your original draft is still available.';
                    }
                };
                return { ...entry, copy };
            });
        const model: LauncherModel = {
            editors,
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
        return html` ${
                this.draft
                    ? html`<button
                          class="mb-4 cursor-pointer text-primary"
                          @click=${() => {
                              this.select();
                              this.host.navigate(editorsPath(organization) + '#untitled');
                          }}
                      >
                          Return to untitled editor
                      </button>`
                    : null
            }
            <x-workspace-launcher .model=${model}></x-workspace-launcher>`;
    }

    render() {
        const current = this.current;
        return html`
            ${this.draft}
            ${this.showDraft && this.draftFailed ? html`<p role="alert">Unable to open editor. Reload the page to retry.</p>` : null}
            ${this.host.home && !current && !this.showDraft ? html`<main data-editor-settings>${this.launcher()}</main>` : null}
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

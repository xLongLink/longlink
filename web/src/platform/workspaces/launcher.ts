import { html, LitElement } from 'lit';

interface EditorEntry {
    origin: string;
    name: string;
    online?: boolean;
    ids: string[];
}

export interface LauncherModel {
    editors: EditorEntry[];
    organization: string;
    solutions(): Promise<{ id: string; name: string }[]>;
    recent: string[];
    error: string;
    select(origin: string): void;
    showForm(origin?: string): void;
    forget(origin: string): void;
    navigate(href: string): void;
}

class WorkspaceLauncher extends LitElement {
    static properties = { model: { attribute: false } };
    declare model: LauncherModel;
    private solutions: { id: string; name: string }[] = [];

    protected async firstUpdated() {
        if (!this.model.editors.some((editor) => editor.ids.length)) return;
        try {
            this.solutions = await this.model.solutions();
            if (this.isConnected) this.requestUpdate();
        } catch {
            // A failed shortcut lookup must not block local workspace access.
        }
    }

    protected createRenderRoot() {
        return this;
    }

    private follow(event: MouseEvent, href: string) {
        if (event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        this.model.navigate(href);
    }

    private editor({ origin, name, online, ids }: EditorEntry) {
        const shortcuts = this.solutions
            .filter((item) => ids.includes(item.id))
            .map((item) => ({ name: item.name, href: `/editor/orgs/${this.model.organization}/solutions/${item.id}` }));
        return html`
            <button
                class="flex cursor-pointer flex-wrap items-center gap-3 border-b p-3 text-left hover:bg-muted"
                @click=${() => this.model.select(origin)}
            >
                <i aria-hidden="true" class="codicon codicon-folder"></i>
                <span class="min-w-0 flex-1 truncate">${name}</span>
                <span class="truncate text-xs text-muted-foreground">
                    ${new URL(origin).host} · ${online ? 'Connected' : 'Offline'}
                </span>
            </button>
            ${shortcuts.map(
                ({ name, href }) => html`
                    <a
                        class="flex items-center gap-2 border-b py-2 pr-3 pl-10 hover:bg-muted"
                        href=${href}
                        @click=${(event: MouseEvent) => this.follow(event, href)}
                    >
                        <i aria-hidden="true" class="codicon codicon-extensions"></i>
                        <span class="truncate">${name}</span>
                    </a>
                `
            )}
        `;
    }

    private server(origin: string) {
        const host = new URL(origin).host;
        return html`
            <div class="flex items-center gap-1">
                <button
                    title=${origin}
                    class="flex min-w-0 flex-1 cursor-pointer items-center gap-3 p-3 hover:bg-muted"
                    @click=${() => this.model.showForm(origin)}
                >
                    <i aria-hidden="true" class="codicon codicon-server"></i>
                    <span class="flex-1 truncate text-left">${host}</span>
                    <span class="text-xs text-muted-foreground">Sign in</span>
                </button>
                <button
                    class="grid size-8 cursor-pointer place-items-center hover:bg-muted"
                    aria-label=${`Forget ${host}`}
                    @click=${() => this.model.forget(origin)}
                >
                    <i aria-hidden="true" class="codicon codicon-close"></i>
                </button>
            </div>
        `;
    }

    render() {
        const { editors, recent, error, showForm } = this.model;
        return html`
            <div class="grid grid-cols-1 gap-4">
                <div class="flex flex-wrap items-center justify-between gap-3">
                    <h1 class="text-xl font-semibold">Connected editors</h1>
                    <button
                        class="flex cursor-pointer items-center gap-2 rounded bg-primary px-3 py-2 text-primary-foreground"
                        @click=${() => showForm()}
                    >
                        <i aria-hidden="true" class="codicon codicon-add"></i>Connect to Server
                    </button>
                </div>
                <div class="grid grid-cols-1 border-t">
                    ${editors.length ? editors.map((entry) => this.editor(entry)) : html`<p class="py-6 text-center text-muted-foreground">No connected editors</p>`}
                </div>
                ${
                    recent.length
                        ? html`
                              <section class="grid grid-cols-1 gap-1">
                                  <h2 class="font-semibold">Recent servers on this device</h2>
                                  ${recent.map((origin) => this.server(origin))}
                              </section>
                          `
                        : null
                }
                ${error ? html`<p role="alert" class="text-destructive">${error}</p>` : null}
            </div>
        `;
    }
}

customElements.define('x-workspace-launcher', WorkspaceLauncher);

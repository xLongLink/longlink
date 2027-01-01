import { html, LitElement } from 'lit';

interface EditorEntry {
    origin: string;
    name: string;
    online?: boolean;
    copy?: () => Promise<void>;
}

export interface LauncherModel {
    editors: EditorEntry[];
    recent: string[];
    error: string;
    select(origin: string): void;
    showForm(origin?: string): void;
    forget(origin: string): void;
}

class WorkspaceLauncher extends LitElement {
    static properties = { model: { attribute: false } };
    declare model: LauncherModel;

    protected createRenderRoot() {
        return this;
    }

    private editor({ origin, name, online, copy }: EditorEntry) {
        return html`
            <div class="flex flex-wrap items-center gap-2 border-b">
                <button
                    class="flex min-w-0 flex-1 cursor-pointer flex-wrap items-center gap-3 p-3 text-left hover:bg-muted"
                    @click=${() => this.model.select(origin)}
                >
                    <i aria-hidden="true" class="codicon codicon-folder"></i>
                    <span class="min-w-0 flex-1 truncate">${name}</span>
                    <span class="truncate text-xs text-muted-foreground">
                        ${new URL(origin).host} · ${online ? 'Connected' : 'Offline'}
                    </span>
                </button>
                ${copy ? html`<button class="cursor-pointer p-3 text-primary hover:bg-muted" @click=${copy}>Copy draft to project</button>` : null}
            </div>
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

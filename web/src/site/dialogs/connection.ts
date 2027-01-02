import { html, LitElement } from 'lit';

import { actions, titleBar } from '@/site/dialogs/dialog';
import { endpoint } from '@/site/workspaces/discovery';

export interface ConnectionFormModel {
    recent: string[];
    forget(origin: string): void;
    connect(origin: string, secret: string, signal: AbortSignal): Promise<void>;
    cancel(): void;
}

class ConnectionForm extends LitElement {
    static override properties = { model: { attribute: false } };
    declare model: ConnectionFormModel;
    private request?: AbortController;
    private error = '';

    protected override createRenderRoot() {
        return this;
    }

    protected override firstUpdated() {
        this.querySelector('dialog')?.showModal();
    }

    private useServer(origin: string) {
        const address = this.querySelector<HTMLInputElement>('input[name="address"]');
        const token = this.querySelector<HTMLInputElement>('input[name="token"]');
        if (!address || !token) return;
        address.value = origin;
        token.value = '';
        token.focus();
        this.error = '';
        this.requestUpdate();
    }

    override disconnectedCallback() {
        this.request?.abort();
        super.disconnectedCallback();
    }

    private async submit(event: SubmitEvent) {
        event.preventDefault();
        if (this.request || !(event.currentTarget instanceof HTMLFormElement)) return;
        const values = new FormData(event.currentTarget);
        const request = new AbortController();
        this.request = request;
        this.error = '';
        this.requestUpdate();
        try {
            await this.model.connect(
                endpoint(String(values.get('address'))),
                String(values.get('token')),
                request.signal
            );
        } catch (cause) {
            if (request.signal.aborted) return;
            this.error = cause instanceof Error ? cause.message : 'Connection failed.';
            this.request = undefined;
            this.requestUpdate();
        }
    }

    override render() {
        return html`
            <dialog
                aria-label="Connect to a server"
                class="m-auto w-[min(480px,94vw)] overflow-auto rounded-lg border bg-background text-inherit shadow-xl"
                @cancel=${this.model.cancel}
            >
                ${titleBar('Connect to a server', 'server', this.model.cancel)}
                <form class="grid grid-cols-1 gap-4 p-6" @submit=${this.submit}>
                    <details>
                        <summary class="cursor-pointer text-primary">
                            Install the local server on Linux or macOS
                        </summary>
                        <div class="mt-2 grid gap-2">
                            <p>Run in a terminal:</p>
                            <code class="select-all bg-muted p-2 break-all"
                                >curl -fsSL https://longlink.dev/editor/install.sh | sh</code
                            >
                            <p>In a trusted project folder, run:</p>
                            <code class="select-all bg-muted p-2 break-all">~/.local/bin/longlink-ide .</code>
                            <p>
                                Keep the terminal open and paste the session token below. Anyone with the token can
                                access your files.
                            </p>
                        </div>
                    </details>
                    <label class="grid gap-1"
                        >API address
                        <input
                            class="min-w-0 rounded border bg-background px-3 py-2"
                            type="url"
                            name="address"
                            required
                            autofocus
                            value="http://127.0.0.1:8787"
                            ?readonly=${!!this.request}
                        />
                    </label>
                    <label class="grid gap-1"
                        >Access token
                        <input
                            class="min-w-0 rounded border bg-background px-3 py-2"
                            type="password"
                            name="token"
                            autocomplete="off"
                            required
                            ?readonly=${!!this.request}
                        />
                    </label>
                    ${this.error ? html`<p role="alert" class="text-destructive">${this.error}</p>` : null}
                    ${actions(this.request ? 'Connecting…' : 'Connect', this.model.cancel, !!this.request)}
                </form>
                ${
                    this.model.recent.length
                        ? html` <section class="grid grid-cols-1 gap-1 border-t px-6 py-4">
                              <h2 class="font-medium">Recent servers</h2>
                              ${this.model.recent.map((origin) => {
                                  const host = new URL(origin).host;
                                  return html`<div class="flex items-center gap-1">
                                      <button
                                          class="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded p-2 hover:bg-muted"
                                          ?disabled=${!!this.request}
                                          @click=${() => this.useServer(origin)}
                                      >
                                          <i aria-hidden="true" class="codicon codicon-server"></i>
                                          <span class="flex-1 truncate text-left">${host}</span>
                                          <span class="text-xs text-muted-foreground">Sign in</span>
                                      </button>
                                      <button
                                          aria-label=${`Forget ${host}`}
                                          class="grid size-8 cursor-pointer place-items-center rounded hover:bg-muted"
                                          @click=${() => this.model.forget(origin)}
                                      >
                                          <i aria-hidden="true" class="codicon codicon-close"></i>
                                      </button>
                                  </div>`;
                              })}
                          </section>`
                        : null
                }
            </dialog>
        `;
    }
}

customElements.define('x-connection-form', ConnectionForm);

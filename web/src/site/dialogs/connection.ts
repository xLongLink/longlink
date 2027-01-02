import { html, LitElement } from 'lit';
import { z } from 'zod';

import { api, read } from '@/lib/api';
import { zDevice, zProject } from '@/lib/generated/platform-api-v1/zod.gen';
import { actions, titleBar } from '@/site/dialogs/dialog';
import { endpoint } from '@/site/workspaces/discovery';

const registry = '/api/v1/workstations';

async function authorize(id: string, project: z.infer<typeof zProject>, signal = AbortSignal.timeout(15000)) {
    const result = await api(`${registry}/${id}/access`, 'POST', project, signal);
    const ticket = z.string().parse(await result.json());
    const response = await fetch(`${endpoint(project.origin)}/v1/session`, {
        method: 'POST',
        redirect: 'error',
        credentials: 'omit',
        signal,
        headers: { Authorization: `Bearer ${ticket}` }
    });
    if (!response.ok) throw new Error('Session unavailable.');
    return z.string().parse(await response.json());
}

export interface ConnectionFormModel {
    recent: string[];
    forget(origin: string): void;
    connect(origin: string, secret: string, signal: AbortSignal, renew?: () => Promise<string>): Promise<void>;
    cancel(): void;
}

class ConnectionForm extends LitElement {
    static override properties = { model: { attribute: false } };
    declare model: ConnectionFormModel;
    private request?: AbortController;
    private error = '';
    private devices: z.infer<typeof zDevice>[] = [];
    private code = '';
    private lifetime = new AbortController();
    private refresh?: ReturnType<typeof setTimeout>;
    private expiry?: ReturnType<typeof setTimeout>;

    protected override createRenderRoot() {
        return this;
    }

    protected override firstUpdated() {
        this.querySelector('dialog')?.showModal();
        void this.load();
    }

    private async load() {
        const signal = this.lifetime.signal;
        try {
            this.devices = await read(registry, z.array(zDevice), signal);
            this.requestUpdate();
        } catch {
            if (!signal.aborted) this.error = 'Could not refresh saved workstations.';
            this.requestUpdate();
        }
        if (!signal.aborted) this.refresh = setTimeout(() => void this.load(), 10000);
    }

    private async add() {
        try {
            const result = await api(`${registry}/code`, 'POST', undefined, this.lifetime.signal);
            this.code = z.string().parse(await result.json());
            clearTimeout(this.expiry);
            this.expiry = setTimeout(() => {
                this.code = '';
                this.requestUpdate();
            }, 300000);
        } catch {
            this.error = 'Could not create a pairing code.';
        }
        this.requestUpdate();
    }

    private async revoke(id: string) {
        if (!confirm('Remove this workstation and revoke remote access?')) return;
        try {
            await api(`${registry}/${id}`, 'DELETE', undefined, this.lifetime.signal);
            this.devices = this.devices.filter((device) => device.id !== id);
        } catch {
            this.error = 'Could not remove workstation.';
        }
        this.requestUpdate();
    }

    private async open(id: string, project: z.infer<typeof zProject>) {
        if (this.request) return;
        const request = new AbortController();
        this.request = request;
        this.error = '';
        this.requestUpdate();
        try {
            const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15000)]);
            const secret = await authorize(id, project, signal);
            await this.model.connect(endpoint(project.origin), secret, signal, () => authorize(id, project));
        } catch {
            this.error = 'Could not open project. Check the workstation connection and try again.';
            this.request = undefined;
            this.requestUpdate();
        }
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
        this.lifetime.abort();
        clearTimeout(this.refresh);
        clearTimeout(this.expiry);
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
                <section class="grid gap-3 border-b px-6 py-4">
                    <div class="flex items-center justify-between gap-2">
                        <h2 class="font-medium">Workstations</h2>
                        <button class="cursor-pointer text-primary" @click=${this.add}>Add workstation</button>
                    </div>
                    ${
                        this.code
                            ? html`<div class="grid gap-2">
                                  <p>Install once on Linux or macOS:</p>
                                  <code class="select-all bg-muted p-2 break-all"
                                      >curl -fsSL https://longlink.dev/install.sh | sh</code
                                  >
                                  <p>
                                      Run in a trusted folder. Add more folder paths or <code>--opencode</code> to
                                      include local OpenCode projects.
                                  </p>
                                  <code class="select-all bg-muted p-2 break-all">~/.local/bin/longlink connect .</code>
                                  <p>Paste this private code when prompted. It expires in 5 minutes.</p>
                                  <code class="select-all bg-muted p-2 break-all">${this.code}</code>
                              </div>`
                            : null
                    }
                    ${this.devices.map(
                        (device) =>
                            html`<div class="grid gap-1">
                                <div class="flex items-center gap-2">
                                    <span class="flex-1 truncate">${device.name}</span>
                                    <span class="text-xs text-muted-foreground"
                                        >${device.online ? 'Online' : 'Offline'}</span
                                    >
                                    <button
                                        class="cursor-pointer p-1"
                                        aria-label=${`Remove ${device.name}`}
                                        @click=${() => this.revoke(device.id)}
                                    >
                                        <i class="codicon codicon-close" aria-hidden="true"></i>
                                    </button>
                                </div>
                                ${device.projects.map(
                                    (project) =>
                                        html`<button
                                            class="cursor-pointer truncate rounded px-3 py-1 text-left hover:bg-muted disabled:opacity-50"
                                            ?disabled=${!device.online || !!this.request}
                                            @click=${() => this.open(device.id, project)}
                                        >
                                            ${project.name}
                                        </button>`
                                )}
                            </div>`
                    )}
                </section>
                <form class="grid grid-cols-1 gap-4 p-6" @submit=${this.submit}>
                    <details>
                        <summary class="cursor-pointer text-primary">
                            Install the local server on Linux or macOS
                        </summary>
                        <div class="mt-2 grid gap-2">
                            <p>Run in a terminal:</p>
                            <code class="select-all bg-muted p-2 break-all"
                                >curl -fsSL https://longlink.dev/install.sh | sh</code
                            >
                            <p>In a trusted project folder, run:</p>
                            <code class="select-all bg-muted p-2 break-all">~/.local/bin/longlink .</code>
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

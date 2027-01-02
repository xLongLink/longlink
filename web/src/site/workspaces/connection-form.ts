import { html, LitElement } from 'lit';

import { endpoint } from '@/site/workspaces/discovery';

export interface ConnectionFormModel {
    address?: string;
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
            <form class="mx-auto grid max-w-md gap-4" @submit=${this.submit}>
                <h1 class="text-xl font-semibold">Connect to a server</h1>
                <details>
                    <summary class="cursor-pointer text-primary">Install the local server on Linux or macOS</summary>
                    <div class="mt-2 grid gap-2">
                        <p>Run in a terminal:</p>
                        <code class="select-all bg-muted p-2 break-all"
                            >curl -fsSL https://longlink.dev/editor/install.sh | sh</code
                        >
                        <p>In a trusted project folder, run:</p>
                        <code class="select-all bg-muted p-2 break-all">~/.local/bin/longlink-ide .</code>
                        <p>
                            Keep the terminal open and paste the session token below. Anyone with the token can access
                            your files.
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
                        .value=${this.model.address ?? 'http://127.0.0.1:8787'}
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
                <div class="flex justify-end gap-2">
                    <button
                        class="cursor-pointer rounded border px-3 py-2 hover:bg-muted"
                        type="button"
                        @click=${this.model.cancel}
                    >
                        Cancel
                    </button>
                    <button
                        class="cursor-pointer rounded bg-primary px-3 py-2 text-primary-foreground disabled:opacity-60"
                        type="submit"
                        ?disabled=${!!this.request}
                    >
                        ${this.request ? 'Connecting…' : 'Connect'}
                    </button>
                </div>
            </form>
        `;
    }
}

customElements.define('x-connection-form', ConnectionForm);

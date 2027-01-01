import { html, LitElement } from 'lit';
import { z } from 'zod';

import { api } from '@/lib/api';
import { zLongLinkMetadata, zSolutionCreate } from '@/lib/generated/platform-api-v1/zod.gen';

export interface Creation {
    organizationId: string;
    workspace?: string;
    onSaved(id?: string): Promise<void>;
    onClose(): void;
    report: ((error: unknown) => void) | null;
}

class CreateSolution extends LitElement {
    static properties = { model: { attribute: false } };
    declare model: Creation;
    private request?: AbortController;
    private image = '';
    private metadata?: z.output<typeof zLongLinkMetadata>;
    private draft?: FormData;
    private configuring = false;
    private error = '';
    private created = false;

    protected createRenderRoot() {
        return this;
    }

    protected firstUpdated() {
        this.querySelector('dialog')!.showModal();
    }

    disconnectedCallback() {
        this.request?.abort();
        super.disconnectedCallback();
    }

    private async inspect(image: string, signal: AbortSignal) {
        if (this.image !== image) {
            const metadata = await api(`/api/v1/organizations/${this.model.organizationId}/image`, {
                searchParams: { image },
                signal
            }).json(zLongLinkMetadata);
            if (signal.aborted) return;
            const name = this.draft?.get('name') ?? this.model.workspace?.slice(0, 100) ?? '';
            this.draft = new FormData();
            this.draft.set('name', name);
            this.draft.set('description', metadata.description ?? '');
            this.metadata = metadata;
            this.image = image;
        }
        this.configuring = true;
    }

    private async create(data: FormData, signal: AbortSignal) {
        const envs = Object.fromEntries(
            [...data]
                .filter(([key, value]) => key.startsWith('envs.') && value !== '')
                .map(([key, value]) => [key.slice(5), value])
        );
        const json = zSolutionCreate.parse({
            image: this.image,
            name: String(data.get('name')).trim(),
            description: data.get('description') || null,
            envs
        });
        const response = await api.post(`/api/v1/organizations/${this.model.organizationId}/solutions`, {
            json,
            signal
        });
        if (signal.aborted) return;
        this.created = true;
        const id = z.uuid().safeParse(response.headers.get('X-Solution-Id'));
        await this.model.onSaved(id.data);
        if (!signal.aborted) this.model.onClose();
    }

    private async submit(event: SubmitEvent) {
        event.preventDefault();
        if (this.request || this.created || !(event.currentTarget instanceof HTMLFormElement)) return;
        const form = event.currentTarget;
        const invalid = [...form.querySelectorAll('input')].find(
            (input) => (input.required && !input.value.trim()) || !input.validity.valid
        );
        if (invalid) {
            invalid.focus();
            invalid.reportValidity();
            return;
        }
        const data = new FormData(form);
        const request = new AbortController();
        this.request = request;
        this.error = '';
        this.requestUpdate();
        try {
            if (this.configuring) await this.create(data, request.signal);
            else await this.inspect(String(data.get('image')).trim(), request.signal);
        } catch (error) {
            if (request.signal.aborted) return;
            this.model.report?.(error);
            this.error = this.created
                ? 'Solution created. Refresh the list to see it.'
                : this.configuring
                  ? 'Could not create the Solution. Please try again.'
                  : 'Could not inspect the image. Please try again.';
        } finally {
            this.request = undefined;
            this.requestUpdate();
        }
        await this.updateComplete;
        if (!this.error && this.isConnected) this.querySelector('input')?.focus();
    }

    private async back() {
        this.draft = new FormData(this.querySelector('form')!);
        this.configuring = false;
        this.error = '';
        this.requestUpdate();
        await this.updateComplete;
        this.querySelector('input')?.focus();
    }

    private configuration() {
        return html`
            <label
                >Name<input name="name" required maxlength="100" pattern=".*\\S.*" .value=${this.draft?.get('name')}
            /></label>
            <label
                >Description<input name="description" maxlength="255" .value=${this.draft?.get('description')}
            /></label>
            ${this.metadata?.environments?.map(
                (env) => html`
                    <label
                        >${env.name}<input
                            name=${`envs.${env.name}`}
                            type="password"
                            autocomplete="new-password"
                            pattern=${env.required ? '.*\\S.*' : '.*'}
                            .value=${this.draft?.get(`envs.${env.name}`) ?? ''}
                            ?required=${env.required}
                            placeholder=${env.description ?? ''}
                    /></label>
                `
            )}
        `;
    }

    private source() {
        return html`
            <label
                >Image<input
                    name="image"
                    required
                    autofocus
                    pattern=".*\\S.*"
                    placeholder="ghcr.io/longlink/dashboard:latest"
                    .value=${this.image}
            /></label>
            <button
                type="button"
                class="justify-self-start text-primary underline"
                @click=${() => {
                    this.querySelector('input')!.value = 'ghcr.io/xlonglink/sample:latest';
                }}
            >
                Use sample image
            </button>
        `;
    }

    render() {
        const pending = !!this.request;
        const heading = this.configuring
            ? 'Configure solution'
            : this.model.workspace
              ? `Create solution for ${this.model.workspace}`
              : 'Create solution';
        return html`
            <dialog
                role="dialog"
                aria-label=${heading}
                class="m-auto w-md max-w-[92vw] rounded-lg border bg-background p-5 text-foreground wrap-anywhere backdrop:bg-black/50"
                @cancel=${(event: Event) => {
                    event.preventDefault();
                    if (!pending || !this.configuring) this.model.onClose();
                }}
            >
                <form novalidate @submit=${this.submit}>
                    <h2 class="mb-4 text-lg font-semibold">${heading}</h2>
                    <fieldset
                        ?disabled=${pending || this.created}
                        aria-busy=${String(pending)}
                        class="grid min-w-0 gap-3 [&_label]:grid [&_label]:gap-1 [&_input]:min-w-0 [&_input]:rounded [&_input]:border [&_input]:bg-background [&_input]:px-3 [&_input]:py-2"
                    >
                        ${this.configuring ? this.configuration() : this.source()}
                    </fieldset>
                    ${this.error ? html`<p role="alert" class="mt-3 text-destructive">${this.error}</p>` : null}
                    <div class="mt-5 flex items-center gap-2">
                        <button
                            type="button"
                            class="mr-auto rounded border px-3 py-2"
                            ?disabled=${pending && this.configuring}
                            @click=${this.model.onClose}
                        >
                            ${this.created ? 'Close' : 'Cancel'}
                        </button>
                        ${this.configuring && !this.created ? html`<button type="button" class="rounded border px-3 py-2" ?disabled=${pending} @click=${this.back}>Back</button>` : null}
                        <button
                            type="submit"
                            class="rounded border border-transparent bg-primary px-3 py-2 text-primary-foreground disabled:opacity-60"
                            ?disabled=${pending || this.created}
                        >
                            ${this.configuring ? 'Create' : 'Inspect'}
                        </button>
                    </div>
                </form>
            </dialog>
        `;
    }
}

customElements.define('x-create-solution', CreateSolution);

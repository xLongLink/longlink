import { html, nothing, type TemplateResult } from 'lit';

import { ApiError } from '@/lib/api';

export function message(error: unknown) {
    return error instanceof ApiError ? error.message : 'Request failed. Please try again.';
}

export function form(content: TemplateResult, submit: (data: FormData) => Promise<void>, label?: string) {
    async function send(event: SubmitEvent) {
        event.preventDefault();
        const target = event.currentTarget as HTMLFormElement;
        const fields = target.querySelector('fieldset')!;
        if (fields.disabled) return;
        const data = new FormData(target, event.submitter);
        const status = target.querySelector<HTMLElement>('[role=alert]')!;
        status.textContent = '';
        fields.disabled = true;
        try {
            await submit(data);
        } catch (error) {
            status.textContent = message(error);
            if (error instanceof ApiError && error.status === 401 && target.isConnected)
                target.dispatchEvent(new Event('unauthorized', { bubbles: true }));
        } finally {
            fields.disabled = false;
        }
    }
    return html`<form @submit=${send}>
        <fieldset>${content}${label ? html`<button type="submit">${label}</button>` : nothing}</fieldset>
        <p role="alert"></p>
    </form>`;
}

export function action(label: string, submit: () => Promise<void>, question?: string) {
    return form(
        html``,
        async () => {
            if (!question || confirm(question)) await submit();
        },
        label
    );
}

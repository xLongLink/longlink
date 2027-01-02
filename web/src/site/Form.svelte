<script lang="ts">
    import type { Snippet } from 'svelte';

    import { ApiError } from '@/lib/api';
    import { message } from '@/site/forms';
    let {
        submit,
        label,
        question,
        children
    }: { submit: (data: FormData) => Promise<void>; label?: string; question?: string; children?: Snippet } = $props();

    async function send(event: SubmitEvent) {
        event.preventDefault();
        const target = event.currentTarget as HTMLFormElement;
        const fields = target.querySelector('fieldset')!;
        if (fields.disabled || (question && !confirm(question))) return;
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
</script>

<form onsubmit={send}>
    <fieldset>
        {@render children?.()}
        {#if label}
            <button type="submit">{label}</button>
        {/if}
    </fieldset>
    <p role="alert"></p>
</form>

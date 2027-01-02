<script lang="ts">
    import type { Snippet } from 'svelte';

    import { ApiError } from '@/lib/api';
    import { message } from '@/site/forms';
    let {
        submit,
        autosave = false,
        label,
        question,
        children
    }: {
        submit: (data: FormData) => Promise<void>;
        autosave?: boolean;
        label?: string;
        question?: string;
        children?: Snippet;
    } = $props();

    let pending = $state(false);
    let failure = $state('');

    async function send(event: SubmitEvent) {
        event.preventDefault();
        if (pending || (question && !confirm(question))) return;
        const target = event.currentTarget as HTMLFormElement;
        const data = new FormData(target, autosave ? null : event.submitter);
        failure = '';
        pending = true;
        try {
            await submit(data);
        } catch (error) {
            failure = message(error);
            if (error instanceof ApiError && error.status === 401 && target.isConnected)
                target.dispatchEvent(new Event('unauthorized', { bubbles: true }));
        } finally {
            pending = false;
        }
    }
</script>

<form onsubmit={send} onchange={autosave ? (event) => event.currentTarget.requestSubmit() : undefined}>
    <fieldset disabled={pending}>
        {@render children?.()}
        {#if label && (!autosave || failure)}
            <button type="submit">{label}</button>
        {/if}
    </fieldset>
    <p role="alert">{failure}</p>
</form>

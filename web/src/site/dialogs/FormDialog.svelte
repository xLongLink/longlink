<script lang="ts">
    import type { Snippet } from 'svelte';

    import { dialogClass } from '@/site/dialogs/dialog';
    import TitleBar from '@/site/dialogs/TitleBar.svelte';
    let {
        dialog = $bindable(),
        title,
        icon,
        children
    }: { dialog: HTMLDialogElement; title: string; icon: string; children: Snippet } = $props();
    function reset() {
        const form = dialog?.querySelector('form');
        form?.reset();
        const alert = form?.querySelector('[role=alert]');
        if (alert) alert.textContent = '';
    }
</script>

<dialog bind:this={dialog} aria-label={title} onclose={reset} class={dialogClass}>
    <TitleBar {title} {icon} close={() => dialog.close()} />
    <div class="settings p-6">{@render children()}</div>
</dialog>

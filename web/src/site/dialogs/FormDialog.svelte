<script lang="ts">
    import { onMount, type Snippet } from 'svelte';
    import { on } from 'svelte/events';

    import { dialogClass } from '@/site/dialogs/dialog';
    import TitleBar from '@/site/dialogs/TitleBar.svelte';
    let {
        title,
        icon,
        dismiss,
        children
    }: { title: string; icon: string; dismiss: () => void; children: Snippet<[() => void]> } = $props();
    let dialog: HTMLDialogElement;
    const close = () => dialog?.close();
    onMount(() => {
        dialog.showModal();
        return on(dialog, 'close', dismiss);
    });
</script>

<dialog bind:this={dialog} aria-label={title} class={dialogClass}>
    <TitleBar {title} {icon} {close} />
    <div class="settings p-6">{@render children(close)}</div>
</dialog>

<script lang="ts">
    import { onMount, type Snippet } from 'svelte';
    import { on } from 'svelte/events';

    import { dialogClass } from '@/site/dialogs/dialog';
    import DialogBody from '@/site/dialogs/DialogBody.svelte';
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
    <DialogBody illustration="team">
        <div class="settings">{@render children(close)}</div>
    </DialogBody>
</dialog>

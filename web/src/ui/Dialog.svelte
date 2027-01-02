<!-- SPDX-License-Identifier: MIT -->
<svelte:options customElement={{ shadow: 'none' }} />

<script lang="ts">
    import { localize } from '@/nls.js';
    import { content } from '@/ui/content';
    let { heading, content: body }: { heading: string; content: Node | string } = $props();
    const close = localize('close', 'Close');
</script>

<dialog
    class="x-ui x:rounded-[6px] x:bg-panel x:text-foreground x:p-4 x:max-w-[90vw] x:border-none"
    aria-label={heading}
    onclose={(event: Event) => {
        const dialog = event.currentTarget as HTMLDialogElement;
        $host().dispatchEvent(new CustomEvent('close', { detail: dialog.returnValue }));
    }}
>
    <header class="x:flex x:items-center x:justify-between x:gap-4 x:mb-3">
        <strong>{heading}</strong>
        <button
            type="button"
            class="icon"
            aria-label={close}
            title={close}
            onclick={() => $host().querySelector('dialog')!.close()}
        >
            <x-icon name="close"></x-icon>
        </button>
    </header>
    <div class="x:contents" {@attach content(body)}></div>
</dialog>

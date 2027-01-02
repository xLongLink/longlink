<!-- SPDX-License-Identifier: MIT -->
<svelte:options customElement={{ shadow: 'none' }} />

<script lang="ts">
    import { onMount } from 'svelte';

    import { navigationButton } from '@/ui/navigation.js';

    let { label }: { label: string } = $props();
    $effect(() => {
        $host().ariaLabel = label;
    });
    onMount(() => {
        const host = $host();
        host.role = 'toolbar';
        host.classList.add('x-ui', 'x:flex', 'x:gap-1');
        host.addEventListener('keydown', moveFocus);
        return () => host.removeEventListener('keydown', moveFocus);
    });
    function moveFocus(event: KeyboardEvent) {
        const buttons = $host().querySelectorAll<HTMLButtonElement>(':scope > button:enabled:not([hidden])');
        navigationButton(event, buttons, 'horizontal')?.focus();
    }
</script>

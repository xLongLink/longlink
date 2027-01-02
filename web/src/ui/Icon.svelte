<!-- SPDX-License-Identifier: MIT -->
<svelte:options customElement={{ shadow: 'none' }} />

<script lang="ts">
    import { ThemeIcon } from '@/base/common/themables.js';
    let { name }: { name: string } = $props();
    $host().classList.add('x:inline-flex', 'x:align-middle', 'x:pointer-events-none');
</script>

<span aria-hidden="true" class={ThemeIcon.asClassName({ id: name })}></span>

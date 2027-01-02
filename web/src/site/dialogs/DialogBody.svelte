<script lang="ts">
    import type { Snippet } from 'svelte';

    import TeamSketch from '@/site/dialogs/TeamSketch.svelte';
    import WorkstationSketch from '@/site/dialogs/WorkstationSketch.svelte';

    let { children, illustration }: { children: Snippet; illustration: 'team' | 'workstation' } = $props();
</script>

<div class="flex-1 overflow-auto p-6">
    <div
        class="mx-auto grid min-h-full max-w-[440px] items-center min-[980px]:max-w-[1040px] min-[980px]:grid-cols-2 min-[980px]:gap-[min(8vw,120px)]"
    >
        <div class="mx-auto w-full max-w-[440px] min-w-0">{@render children()}</div>
        <div class="hidden min-[980px]:block" aria-hidden="true">
            {#if illustration === 'team'}
                <TeamSketch />
            {:else}
                <WorkstationSketch />
            {/if}
        </div>
    </div>
</div>

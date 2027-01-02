<script lang="ts">
    import Frame from '@/site/workspaces/Frame.svelte';
    import type { SampleSession } from '@/workbench/browser/session';

    let { account }: SampleSession = $props();
    let error = $state('');
    document.title = 'LongLink';
</script>

{#if error}
    <div class="grid h-full place-content-center justify-items-center gap-4 p-6 text-center">
        <p role="alert">{error}</p>
        <button
            class="cursor-pointer rounded bg-primary px-4 py-2 text-primary-foreground"
            onclick={() => (error = '')}
        >
            Retry
        </button>
    </div>
{:else}
    <Frame title="Sample project" session={{ account }} fail={(message) => (error = message)} />
{/if}

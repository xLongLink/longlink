<script lang="ts">
    import type { View } from '@/site/view';
    let { text, page, action, retry }: { text?: string; page?: View; action?: () => void; retry?: () => void } =
        $props();
</script>

{#if page}
    <main
        {@attach page}
        class="settings mx-auto mt-[10vh] w-[min(390px,94vw)] rounded-[8px] border bg-background p-[24px] text-[15px]"
    ></main>
{:else if action}
    <button onclick={action}>{text}</button>
{:else if retry}
    <p role="alert">{text}</p>
    <button onclick={retry}>Retry</button>
{:else}
    <p role="status">{text}</p>
{/if}

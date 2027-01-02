<script lang="ts">
    import type { Snippet } from 'svelte';
    let { title, icon, close, children }: { title: string; icon: string; close: () => void; children?: Snippet } =
        $props();
</script>

<header
    class="flex h-[33px] shrink-0 items-center gap-2 bg-[light-dark(#e8e8e8,#505050)] pr-2 pl-4 text-xs font-semibold"
>
    <i class="codicon codicon-{icon}" aria-hidden="true"></i>
    <span class="flex-1">{title}</span>
    {@render children?.()}
    <button
        class="grid size-8 cursor-pointer place-items-center rounded hover:bg-current/10"
        aria-label="Close"
        onclick={close}
    >
        <i class="codicon codicon-close" aria-hidden="true"></i>
    </button>
</header>

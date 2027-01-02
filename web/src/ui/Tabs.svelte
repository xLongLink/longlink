<!-- SPDX-License-Identifier: MIT -->
<svelte:options customElement={{ shadow: 'none', props: { selected: { type: 'Number' } } }} />

<script lang="ts">
    import { content } from '@/ui/content';
    import type { Tab } from '@/ui/index';
    import { navigationIndex } from '@/ui/navigation.js';
    let {
        label,
        tabs = [],
        selected = $bindable(0)
    }: { label: string; tabs: readonly Tab[]; selected?: number } = $props();
    const tabId = $props.id();
    $effect(() => {
        if (!tabs[selected]) selected = 0;
    });
    function select(index: number) {
        if (index === selected) return;
        selected = index;
        $host().dispatchEvent(new Event('change', { bubbles: true }));
    }

    function moveFocus(event: KeyboardEvent) {
        const next = navigationIndex(event, selected, tabs.length, 'horizontal');
        if (next === undefined) return;
        select(next);
        $host().querySelector<HTMLButtonElement>(`#${tabId}-${next}`)?.focus();
    }
</script>

<div class="x-ui x:flex x:overflow-x-auto" role="tablist" aria-label={label} onkeydown={moveFocus}>
    {#each tabs as tab, index}
        <button
            type="button"
            role="tab"
            id="{tabId}-{index}"
            class="x:rounded-none x:whitespace-nowrap x:bg-transparent x:text-foreground x:aria-selected:[box-shadow:inset_0_-2px_var(--vscode-focusBorder)]"
            aria-controls="{tabId}-panel-{index}"
            aria-selected={selected === index}
            tabindex={selected === index ? 0 : -1}
            onclick={() => select(index)}
        >
            {tab.label}
        </button>
    {/each}
</div>
{#each tabs as tab, index}
    <div
        role="tabpanel"
        tabindex="0"
        id="{tabId}-panel-{index}"
        aria-labelledby="{tabId}-{index}"
        hidden={selected !== index}
    >
        <div class="x:contents" {@attach content(tab.content)}></div>
    </div>
{/each}

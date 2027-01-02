<!-- SPDX-License-Identifier: MIT -->
<svelte:options customElement={{ shadow: 'none' }} />

<script lang="ts">
    import type { DropdownAction } from '@/ui/index';
    import { navigationButton } from '@/ui/navigation.js';
    let { label, actions }: { label: string; actions: readonly DropdownAction[] } = $props();
    const menuId = $props.id();
    let first = $derived(actions.findIndex((action) => !action.disabled));
    function moveFocus(event: KeyboardEvent) {
        const buttons = $host().querySelectorAll<HTMLButtonElement>('[role=menuitem]:enabled');
        const next = navigationButton(event, buttons, 'vertical');
        if (!next) return;
        if (!$host().querySelector(':popover-open')) $host().querySelector('button')!.click();
        next.focus();
    }
</script>

<div role="group" class="x-ui x:inline-flex" onkeydown={moveFocus}>
    <button type="button" class="secondary" aria-haspopup="menu" popovertarget={menuId} disabled={first < 0}>
        {label}
        <x-icon name="chevron-down"></x-icon>
    </button>
    <div
        id={menuId}
        popover="auto"
        role="menu"
        aria-label={label}
        class="x:inset-auto x:m-0 x:p-1 x:bg-menu x:text-menu-text x:rounded-[4px] x:border-none x:[position-area:bottom_span-right] x:[position-try-fallbacks:flip-block,flip-inline]"
    >
        {#each actions as action, index}
            <button
                type="button"
                role="menuitem"
                class="x:block x:w-full x:text-left x:bg-transparent x:text-menu-text"
                disabled={action.disabled}
                autofocus={index === first}
                onclick={(event: MouseEvent) => {
                    (event.currentTarget as HTMLElement).parentElement!.hidePopover();
                    $host().querySelector('button')!.focus();
                    action.run();
                }}
            >
                {action.label}
            </button>
        {/each}
    </div>
</div>

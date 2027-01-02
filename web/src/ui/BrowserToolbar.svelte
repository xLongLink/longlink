<!-- SPDX-License-Identifier: MIT -->
<svelte:options customElement={{ shadow: 'none' }} />

<script lang="ts">
    import { Codicon } from '@/base/common/codicons.js';
    import type { ThemeIcon } from '@/base/common/themables.js';
    import { localize } from '@/nls.js';
    import type { BrowserControls } from '@/ui/index';
    import { browserUrl, invalidUrl } from '@/workbench/contrib/browserView/common/simpleBrowser.js';
    let { history, navigate, openExternal }: BrowserControls = $props();
    let address: HTMLInputElement;
    $effect(() => {
        address.setCustomValidity('');
        address.value = history?.current ?? '';
    });
    function submit(event: SubmitEvent) {
        event.preventDefault();
        const url = browserUrl(address.value);
        if (url) return navigate(url);
        address.setCustomValidity(invalidUrl);
        address.reportValidity();
    }
</script>

{#snippet button(icon: ThemeIcon, label: string, run: () => void, enabled = true)}
    <button type="button" class="icon" title={label} aria-label={label} disabled={!enabled} onclick={run}>
        <x-icon name={icon.id}></x-icon>
    </button>
{/snippet}
<form onsubmit={submit}>
    <x-toolbar class="x:bg-panel x:px-2 x:py-1.5" label={localize('navigation', 'Browser navigation')}>
        {@render button(Codicon.arrowLeft, localize('back', 'Back'), () => navigate(-1), !!history?.canGoBack)}
        {@render button(Codicon.arrowRight, localize('forward', 'Forward'), () => navigate(1), !!history?.canGoForward)}
        {@render button(Codicon.refresh, localize('reload', 'Reload'), () => navigate())}
        <input
            bind:this={address}
            type="url"
            class="x:flex-1"
            required
            aria-label={localize('address', 'Address')}
            oninput={() => address.setCustomValidity('')}
        />
        {@render button(Codicon.linkExternal, localize('external', 'Open in Browser'), () => {
            const url = browserUrl(address.value);
            if (url) openExternal(url);
        })}
    </x-toolbar>
</form>

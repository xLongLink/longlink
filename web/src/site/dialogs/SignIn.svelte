<script lang="ts">
    import TitleBar from '@/site/dialogs/TitleBar.svelte';
    let { dialog }: { dialog: HTMLDialogElement } = $props();
</script>

<TitleBar title="Account" icon="account" close={() => dialog.close()}>
    <button
        class="ml-auto grid size-8 cursor-pointer place-items-center rounded hover:bg-current/10"
        aria-label="Maximize"
        onclick={(event: MouseEvent) => {
            const maximized = dialog.toggleAttribute('data-maximized');
            (event.currentTarget as HTMLButtonElement).ariaLabel = maximized ? 'Restore' : 'Maximize';
        }}
    >
        <span class="codicon codicon-screen-full group-data-maximized:hidden!"></span>
        <span class="codicon codicon-screen-normal group-[:not([data-maximized])]:hidden!"></span>
    </button>
</TitleBar>
<div class="flex flex-1 overflow-auto p-6">
    <div class="settings m-auto w-full max-w-[360px] [&_h1]:text-[26px] [&_input]:bg-[light-dark(#eee,#3c3c3c)]"></div>
</div>

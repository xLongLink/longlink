<script lang="ts">
    import Organization from '@/site/dialogs/Organization.svelte';
    import type { SidebarModel } from '@/site/layouts/sidebar';
    import Sidebar from '@/site/layouts/Sidebar.svelte';
    import type { EditorList, WorkspaceHost } from '@/site/workspaces/workspaces';
    import Workspaces from '@/site/workspaces/Workspaces.svelte';
    type State = { model: SidebarModel; host: WorkspaceHost; error: boolean };
    let { initial, refresh, retry }: { initial: State; refresh: () => Promise<void>; retry: () => void } = $props();
    let shell = $state.raw(initial);
    let connections = $state.raw<EditorList>();
    let sidebar: ReturnType<typeof Sidebar>;
    let workspaces: ReturnType<typeof Workspaces>;
    let organization: ReturnType<typeof Organization>;
    export function update(next: State) {
        shell = next;
    }
    export function updateSidebar(changes: Partial<SidebarModel>) {
        shell = { ...shell, model: { ...shell.model, ...changes } };
    }
    export function showEditors(editors: EditorList) {
        connections = editors;
    }
    export function createOrganization() {
        organization?.show();
    }
    export function showMenu(settings: () => void) {
        sidebar.showMenu(settings);
    }
    export function hasDirty() {
        return workspaces.hasDirty();
    }
</script>

<div class="editor-shell grid h-dvh grid-cols-[auto_minmax(0,1fr)] gap-[4px] p-[4px]">
    <x-editor-sidebar
        class="grid grid-cols-[44px_clamp(196px,19vw,300px)] grid-rows-[auto_minmax(0,1fr)] overflow-hidden rounded-[8px] bg-popover"
    >
        <Sidebar bind:this={sidebar} model={shell.model} {connections} />
    </x-editor-sidebar>
    <div class="editor-content @container overflow-auto rounded-[8px] bg-background">
        {#if shell.error}
            <button onclick={retry}>Unable to load account or organizations. Retry</button>
        {/if}
        <x-workspaces class="contents">
            {#key shell.host.user}
                <Workspaces bind:this={workspaces} host={shell.host} />
            {/key}
        </x-workspaces>

        {#if !shell.host.home}
            <main
                data-editor-settings
                class="settings mx-auto max-w-[960px] px-[48px] py-[32px] [@media(max-width:680px)]:px-[14px] [@media(max-width:680px)]:py-[20px]"
            ></main>
        {/if}
        {#if shell.model.user}
            {#key shell.model.user.id}
                <Organization bind:this={organization} {refresh} />
            {/key}
        {/if}
    </div>
</div>

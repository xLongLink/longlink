<script lang="ts">
    import Organization from '@/site/dialogs/Organization.svelte';
    import type { SidebarModel } from '@/site/layouts/sidebar';
    import Sidebar from '@/site/layouts/Sidebar.svelte';
    import type { SettingsPage } from '@/site/routes/settings';
    import type { View } from '@/site/view';
    import Guest from '@/site/workspaces/Guest.svelte';
    import { createServers, setServers } from '@/site/workspaces/servers';
    import type { WorkspaceHost } from '@/site/workspaces/workspaces';
    import Workspaces from '@/site/workspaces/Workspaces.svelte';
    type State = { model: SidebarModel; host: WorkspaceHost; error: boolean; page?: View };
    let { initial, refresh, retry }: { initial: State; refresh: () => Promise<void>; retry: () => void } = $props();
    let shell = $state.raw<State & { locked?: boolean }>(initial);
    let container: HTMLDivElement;
    setServers(
        createServers(
            () => shell.host.user,
            () => container.dispatchEvent(new Event('unauthorized', { bubbles: true }))
        )
    );
    let sidebar: ReturnType<typeof Sidebar>;
    let guest = $state.raw<ReturnType<typeof Guest>>();
    let workspaces = $state.raw<ReturnType<typeof Workspaces>>();
    let organization = $state.raw<{ user: string }>();
    export function lock() {
        organization = undefined;
        shell = { ...shell, locked: true };
    }
    export function update(next: State) {
        shell = next;
    }
    export function showPage({ content, directory }: SettingsPage) {
        if (shell.model.route.workspace) {
            shell = { ...shell, model: { ...shell.model, directory: content } };
            return;
        }
        shell = {
            ...shell,
            model: { ...shell.model, directory },
            page(target) {
                const cleanup = content(target);
                document.title = `${target.querySelector('h1')?.textContent ?? 'Settings'} | LongLink`;
                return cleanup;
            }
        };
    }
    export function updateUser(user: SidebarModel['user']) {
        shell = { ...shell, model: { ...shell.model, user } };
    }
    export function updateMemberships(next: Pick<SidebarModel, 'id' | 'groups' | 'organizations'>) {
        shell = { ...shell, model: { ...shell.model, ...next } };
    }
    export function createOrganization() {
        if (shell.model.user && !shell.locked) organization = { user: shell.model.user.id };
    }
    export function showMenu(settings: () => void) {
        sidebar?.showMenu(settings);
    }
    export function hasDirty() {
        return Boolean(workspaces?.hasDirty() || guest?.hasDirty());
    }
</script>

<div bind:this={container} class="editor-shell grid h-dvh grid-cols-[auto_minmax(0,1fr)] gap-[4px] p-[4px]">
    {#if !shell.locked}
        <x-editor-sidebar
            class="grid grid-cols-[44px_clamp(196px,19vw,300px)] grid-rows-[auto_minmax(0,1fr)] overflow-hidden rounded-[8px] bg-popover"
        >
            <Sidebar bind:this={sidebar} model={shell.model} connections={workspaces?.connections} />
        </x-editor-sidebar>
    {/if}
    <div class="editor-content @container overflow-auto rounded-[8px] bg-background">
        {#if shell.error}
            <button
                class="fixed right-4 bottom-10 z-20 max-w-[calc(100%-2rem)] cursor-pointer rounded border bg-popover px-4 py-2 text-popover-foreground shadow-lg"
                onclick={retry}
            >
                Unable to load account or organizations. Retry
            </button>
        {/if}
        <x-workspaces class="contents">
            {#if shell.host.user}
                <Workspaces bind:this={workspaces} host={shell.host} model={shell.model} locked={shell.locked} />
            {:else if shell.model.route.home || guest}
                <Guest bind:this={guest} account={shell.host.account} visible={shell.model.route.home} />
            {/if}
        </x-workspaces>

        {#if !shell.model.route.workspace}
            <main
                {@attach shell.page}
                data-editor-settings
                class="settings mx-auto max-w-[960px] px-[48px] py-[32px] [@media(max-width:680px)]:px-[14px] [@media(max-width:680px)]:py-[20px]"
            ></main>
        {/if}
        {#if organization && organization.user === shell.model.user?.id}
            {#key organization}
                <Organization account={organization.user} {refresh} dismiss={() => (organization = undefined)} />
            {/key}
        {/if}
    </div>
</div>

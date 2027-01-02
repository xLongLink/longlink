<script lang="ts">
    import { onMount } from 'svelte';

    import { type Server, watchServers } from '@/site/workspaces/servers';

    let { href }: { href: string } = $props();
    let servers = $state.raw<Server[]>();
    let failed = $state(false);
    onMount(() =>
        watchServers((result) => {
            failed = !result;
            if (result) servers = result;
        })
    );
</script>

<div class="flex h-8 items-center justify-between pl-3 font-medium">
    Servers
    <span>
        <a title="Manage servers" aria-label="Manage servers" {href}>
            <i class="codicon codicon-add" aria-hidden="true"></i>
        </a>
    </span>
</div>
{#if failed}
    <p role="alert" class="px-3 py-2 text-destructive">Could not refresh servers.</p>
{:else if !servers}
    <p class="px-3 py-2 text-muted-foreground">Loading…</p>
{:else if !servers.length}
    <p class="px-3 py-2 text-muted-foreground">No paired servers</p>
{/if}
{#each servers ?? [] as server}
    <a href={href + server.id} title={`View projects on ${server.name}`}>
        <i class="codicon codicon-server" aria-hidden="true"></i>
        <span class="flex-1 truncate">{server.name}</span>
        <span class="text-xs text-muted-foreground capitalize">{server.status}</span>
    </a>
{/each}

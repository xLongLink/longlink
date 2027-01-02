<script lang="ts">
    import { getServers } from '@/site/workspaces/servers';

    let { href, selected }: { href: string; selected?: string } = $props();
    const devices = getServers();
    const { servers, failed } = $derived($devices);
</script>

<div class="flex h-8 items-center justify-between pl-3 font-medium">
    Servers
    <span>
        <a title="Add workstation" aria-label="Add workstation" {href}>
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
    <a
        href={href + server.id}
        title={`View projects on ${server.name}`}
        aria-current={selected === server.id ? 'page' : undefined}
    >
        <i class="codicon codicon-server" aria-hidden="true"></i>
        <span class="flex-1 truncate">{server.name}</span>
        <span class="text-xs text-muted-foreground capitalize">{server.status}</span>
    </a>
{/each}

<script lang="ts">
    import { onDestroy, onMount } from 'svelte';
    import { z } from 'zod';

    import { api } from '@/lib/api';
    import { zProject } from '@/lib/generated/platform-api-v1/zod.gen';
    import { dialogClass } from '@/site/dialogs/dialog';
    import TitleBar from '@/site/dialogs/TitleBar.svelte';
    import { endpoint } from '@/site/workspaces/discovery';
    import { getServers, registry } from '@/site/workspaces/servers';

    async function authorize(id: string, project: z.infer<typeof zProject>, signal = AbortSignal.timeout(15000)) {
        const result = await api(`${registry}/${id}/access`, 'POST', project, signal);
        const ticket = z.string().parse(await result.json());
        const response = await fetch(`${endpoint(project.origin)}/v1/session`, {
            method: 'POST',
            redirect: 'error',
            credentials: 'omit',
            signal,
            headers: { Authorization: `Bearer ${ticket}` }
        });
        if (!response.ok) throw new Error('Session unavailable.');
        return z.string().parse(await response.json());
    }

    let {
        server,
        connect,
        cancel
    }: {
        server?: string;
        connect(
            device: string,
            name: string,
            origin: string,
            signal: AbortSignal,
            authorize: (signal?: AbortSignal) => Promise<string>
        ): Promise<string | undefined>;
        cancel(): void;
    } = $props();
    let opening = $state(false);
    let error = $state('');
    const saved = getServers()();
    const devices = $derived($saved.servers ?? []);
    let selected = $state<string>();
    const workstation = $derived(devices.find((device) => device.id === selected));
    const title = $derived(workstation ? 'Projects' : 'Workstations');
    let code = $state('');
    let adding = $state(false);
    const lifetime = new AbortController();
    let expiry: ReturnType<typeof setTimeout> | undefined;
    let dialog: HTMLDialogElement;
    onMount(() => {
        selected = server;
        dialog.showModal();
    });

    async function add() {
        adding = true;
        error = '';

        try {
            const result = await api(`${registry}/code`, 'POST', undefined, lifetime.signal);
            code = z.string().parse(await result.json());
            if (lifetime.signal.aborted) return;
            clearTimeout(expiry);
            expiry = setTimeout(() => {
                code = '';
            }, 300000);
        } catch {
            error = 'Could not create a pairing code.';
        }
        adding = false;
    }

    async function revoke(id: string) {
        if (!confirm('Remove this workstation and revoke remote access?')) return;
        try {
            await saved.revoke(id, lifetime.signal);
        } catch {
            error = 'Could not remove workstation.';
        }
    }

    async function open(id: string, project: z.infer<typeof zProject>) {
        if (opening) return;
        opening = true;
        error = '';

        try {
            const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(15000)]);
            const origin = endpoint(project.origin);
            error = (await connect(id, project.name, origin, signal, (signal) => authorize(id, project, signal))) ?? '';
        } catch {
            error = 'Could not open project. Check the workstation connection and try again.';
        } finally {
            opening = false;
        }
    }

    onDestroy(() => {
        lifetime.abort();
        clearTimeout(expiry);
    });
</script>

<dialog bind:this={dialog} aria-label={title} class={dialogClass} oncancel={cancel}>
    <TitleBar {title} icon={workstation ? 'folder' : 'server'} close={cancel} />
    <section class="grid grid-cols-1 gap-4 p-6">
        {#if !code && !devices.length && !error && !$saved.failed}
            <p>Add a workstation to get a pairing code.</p>
        {/if}

        {#if code && !workstation}
            <div class="grid gap-2">
                <p>Install once on Linux or macOS:</p>
                <code class="select-all bg-muted p-2 break-all">curl -fsSL https://longlink.dev/install.sh | sh</code>
                <p>
                    Run in a trusted folder. Add more folder paths or <code>--opencode</code>
                    to include local OpenCode projects.
                </p>
                <code class="select-all bg-muted p-2 break-all">~/.local/bin/longlink connect .</code>
                <p>Paste this private code when prompted. It expires in 5 minutes.</p>
                <code class="select-all bg-muted p-2 break-all">{code}</code>
            </div>
        {/if}

        {#if workstation}
            <div class="flex items-center gap-2">
                <button
                    class="grid size-7 shrink-0 cursor-pointer place-items-center rounded hover:bg-muted"
                    aria-label="Back to workstations"
                    disabled={opening}
                    onclick={() => {
                        selected = undefined;
                        error = '';
                    }}
                >
                    <i class="codicon codicon-arrow-left" aria-hidden="true"></i>
                </button>
                <span class="flex-1 truncate font-medium">{workstation.name}</span>
                <span class="text-xs text-muted-foreground capitalize" aria-live="polite">{workstation.status}</span>
            </div>
            <div class="grid grid-cols-1 gap-1">
                {#each workstation.projects as project}
                    <button
                        class="flex cursor-pointer items-center gap-2 rounded px-2 py-2 text-left hover:bg-muted disabled:opacity-50"
                        disabled={!workstation.online || opening}
                        onclick={() => workstation && open(workstation.id, project)}
                    >
                        <i class="codicon codicon-folder" aria-hidden="true"></i>
                        <span class="truncate">{project.name}</span>
                    </button>
                {:else}
                    <p class="text-muted-foreground">No projects available.</p>
                {/each}
            </div>
        {:else}
            {#each devices as device}
                <div class="flex items-center gap-1">
                    <button
                        class="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded p-2 text-left hover:bg-muted"
                        aria-label={`View projects on ${device.name}`}
                        onclick={() => {
                            selected = device.id;
                            error = '';
                        }}
                    >
                        <i class="codicon codicon-server" aria-hidden="true"></i>
                        <span class="flex-1 truncate">{device.name}</span>
                        <span class="text-xs text-muted-foreground capitalize" aria-live="polite">{device.status}</span>
                        <i class="codicon codicon-chevron-right" aria-hidden="true"></i>
                    </button>
                    <button
                        class="grid size-7 shrink-0 cursor-pointer place-items-center rounded hover:bg-muted"
                        aria-label={`Remove ${device.name}`}
                        onclick={() => revoke(device.id)}
                    >
                        <i class="codicon codicon-close" aria-hidden="true"></i>
                    </button>
                </div>
            {/each}
        {/if}

        {#if error || $saved.failed}
            <p role="alert" class="text-destructive">
                {error || 'Could not refresh saved workstations.'}
            </p>
        {/if}
        <div class="flex items-center justify-end gap-3">
            <button class="cursor-pointer rounded px-3 py-2 hover:bg-muted" onclick={cancel}>Cancel</button>
            {#if !workstation}
                <button
                    class="cursor-pointer rounded bg-primary px-3 py-2 text-primary-foreground disabled:opacity-60"
                    disabled={opening || adding}
                    onclick={add}
                >
                    {adding ? 'Creating code…' : code ? 'New pairing code' : 'Add workstation'}
                </button>
            {/if}
        </div>
    </section>
</dialog>

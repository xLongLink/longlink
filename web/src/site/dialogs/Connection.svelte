<script lang="ts">
    import { onDestroy, onMount } from 'svelte';
    import { z } from 'zod';

    import { api } from '@/lib/api';
    import { zWorkstationCreate } from '@/lib/generated/platform-api-v1/zod.gen';
    import Actions from '@/site/dialogs/Actions.svelte';
    import { dialogClass } from '@/site/dialogs/dialog';
    import DialogBody from '@/site/dialogs/DialogBody.svelte';
    import TitleBar from '@/site/dialogs/TitleBar.svelte';
    import Form from '@/site/Form.svelte';
    import { getServers, registry } from '@/site/workspaces/servers';
    import type { AdvertisedProject } from '@/site/workspaces/workspaces';

    let {
        server,
        connect,
        cancel
    }: {
        server?: string;
        connect(device: string, project: AdvertisedProject, signal: AbortSignal): Promise<string | undefined>;
        cancel(): void;
    } = $props();
    let opening = $state(false);
    let error = $state('');
    const saved = getServers();
    const devices = $derived($saved.servers ?? []);
    let selected = $state<string>();
    const workstation = $derived(devices.find((device) => device.id === (server || selected)));
    let addOnly = $derived(server === '');
    const title = $derived(addOnly ? 'Add workstation' : workstation ? 'Projects' : 'Workstations');
    let code = $state('');
    let name = $state('');
    const lifetime = new AbortController();
    let expiry: ReturnType<typeof setTimeout> | undefined;
    let dialog: HTMLDialogElement;
    onMount(() => {
        if (!server) dialog.showModal();
    });

    async function add() {
        const result = await api(`${registry}/code`, 'POST', { name: name.trim() }, lifetime.signal, saved.account());
        code = z.string().parse(await result.json());
        if (lifetime.signal.aborted) return;
        expiry = setTimeout(() => {
            code = '';
        }, 300000);
    }

    async function revoke(id: string) {
        if (!confirm('Remove this workstation and revoke remote access?')) return;
        try {
            await saved.revoke(id, lifetime.signal);
        } catch {
            error = 'Could not remove workstation.';
        }
    }

    async function open(device: string, project: AdvertisedProject) {
        if (opening) return;
        opening = true;
        error = '';

        try {
            const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(15000)]);
            error = (await connect(device, project, signal)) ?? '';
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

{#snippet projects(device: (typeof devices)[number])}
    <div class="grid grid-cols-1 gap-1">
        {#each device.projects as project}
            <button
                class="flex cursor-pointer items-center gap-2 rounded px-2 py-2 text-left hover:bg-muted disabled:opacity-50"
                disabled={!device.online || opening}
                onclick={() => open(device.id, project)}
            >
                <i class="codicon codicon-folder" aria-hidden="true"></i>
                <span class="truncate">{project.name}</span>
            </button>
        {:else}
            <p class="text-muted-foreground">No projects available.</p>
        {/each}
    </div>
{/snippet}

{#if server}
    <main class="mx-auto grid max-w-[960px] grid-cols-1 content-start gap-4 px-4 py-8 sm:px-12">
        {#if workstation}
            <header class="flex items-center gap-3 border-b pb-4">
                <h1 class="min-w-0 flex-1 truncate text-xl font-semibold">{workstation.name}</h1>
                <span class="text-muted-foreground capitalize" aria-live="polite">{workstation.status}</span>
            </header>
            <h2 class="font-semibold">Projects</h2>
            {@render projects(workstation)}
        {:else if !$saved.failed}
            <p role="status">{$saved.servers ? 'Workstation unavailable.' : 'Loading…'}</p>
        {/if}
        {#if error || $saved.failed}
            <p role="alert" class="text-destructive">{error || 'Could not refresh saved workstations.'}</p>
        {/if}
    </main>
{:else}
    <dialog bind:this={dialog} aria-label={title} class={dialogClass} oncancel={cancel}>
        <TitleBar {title} icon={workstation ? 'folder' : 'server'} close={cancel} />
        <DialogBody illustration="workstation">
            {#if addOnly}
                <div class="settings">
                    {#if code}
                        <p>Pairing code for {name.trim()}</p>
                        <code class="block select-all bg-muted p-2 break-all">{code}</code>
                        <button onclick={cancel}>Done</button>
                    {:else}
                        <Form submit={add}>
                            <label>
                                Name
                                <input
                                    bind:value={name}
                                    name="name"
                                    autofocus
                                    required
                                    pattern=".*\S.*"
                                    maxlength={zWorkstationCreate.shape.name.maxLength}
                                />
                            </label>
                            <Actions label="Create" {cancel} />
                        </Form>
                    {/if}
                </div>
            {:else}
                <section class="grid grid-cols-1 gap-4">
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
                            <span class="text-xs text-muted-foreground capitalize" aria-live="polite"
                                >{workstation.status}</span
                            >
                        </div>
                        {@render projects(workstation)}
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
                                    <span class="text-xs text-muted-foreground capitalize" aria-live="polite"
                                        >{device.status}</span
                                    >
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
                                disabled={opening}
                                onclick={() => (addOnly = true)}
                            >
                                Add workstation
                            </button>
                        {/if}
                    </div>
                </section>
            {/if}
        </DialogBody>
    </dialog>
{/if}

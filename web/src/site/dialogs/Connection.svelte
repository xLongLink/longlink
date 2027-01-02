<script lang="ts">
    import { onDestroy, onMount } from 'svelte';
    import { z } from 'zod';

    import { api, read } from '@/lib/api';
    import { zDevice, zProject } from '@/lib/generated/platform-api-v1/zod.gen';
    import { dialogClass } from '@/site/dialogs/dialog';
    import TitleBar from '@/site/dialogs/TitleBar.svelte';
    import { endpoint } from '@/site/workspaces/discovery';

    const registry = '/api/v1/workstations';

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
        connect,
        cancel
    }: {
        connect(origin: string, secret: string, signal: AbortSignal, renew: () => Promise<string>): Promise<void>;
        cancel(): void;
    } = $props();
    let request = $state<AbortController>();
    let error = $state('');
    let devices = $state.raw<z.infer<typeof zDevice>[]>([]);
    let code = $state('');
    let adding = $state(false);
    let unavailable = $state(false);
    const lifetime = new AbortController();
    let refresh: ReturnType<typeof setTimeout> | undefined;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    let dialog: HTMLDialogElement;
    onMount(() => {
        dialog.showModal();
        void load();
    });
    async function load() {
        const signal = lifetime.signal;
        try {
            devices = await read(registry, z.array(zDevice), signal);
            unavailable = false;
        } catch {
            if (!signal.aborted) unavailable = true;
        }
        if (!signal.aborted) refresh = setTimeout(() => void load(), 10000);
    }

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
            await api(`${registry}/${id}`, 'DELETE', undefined, lifetime.signal);
            devices = devices.filter((device) => device.id !== id);
        } catch {
            error = 'Could not remove workstation.';
        }
    }

    async function open(id: string, project: z.infer<typeof zProject>) {
        if (request) return;
        const attempt = new AbortController();
        request = attempt;
        error = '';

        try {
            const signal = AbortSignal.any([attempt.signal, AbortSignal.timeout(15000)]);
            const secret = await authorize(id, project, signal);
            await connect(endpoint(project.origin), secret, signal, () => authorize(id, project));
        } catch {
            error = 'Could not open project. Check the workstation connection and try again.';
            request = undefined;
        }
    }

    onDestroy(() => {
        lifetime.abort();
        clearTimeout(refresh);
        clearTimeout(expiry);
        request?.abort();
    });
</script>

<dialog bind:this={dialog} aria-label="Workstations" class={dialogClass} oncancel={cancel}>
    <TitleBar title="Workstations" icon="server" close={cancel} />
    <section class="grid grid-cols-1 gap-4 p-6">
        {#if !code && !devices.length && !error && !unavailable}
            <p>Add a workstation to get a pairing code.</p>
        {/if}

        {#if code}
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

        {#each devices as device}
            <div class="grid gap-1">
                <div class="flex items-center gap-2">
                    <span class="flex-1 truncate">{device.name}</span>
                    <span class="text-xs text-muted-foreground">{device.online ? 'Online' : 'Offline'}</span>
                    <button
                        class="cursor-pointer p-1"
                        aria-label={`Remove ${device.name}`}
                        onclick={() => revoke(device.id)}
                    >
                        <i class="codicon codicon-close" aria-hidden="true"></i>
                    </button>
                </div>

                {#each device.projects as project}
                    <button
                        class="cursor-pointer truncate rounded px-3 py-1 text-left hover:bg-muted disabled:opacity-50"
                        disabled={!device.online || !!request}
                        onclick={() => open(device.id, project)}
                    >
                        {project.name}
                    </button>
                {/each}
            </div>
        {/each}

        {#if error || unavailable}
            <p role="alert" class="text-destructive">
                {error || 'Could not refresh saved workstations.'}
            </p>
        {/if}
        <div class="flex items-center justify-end gap-3">
            <button class="cursor-pointer rounded px-3 py-2 hover:bg-muted" onclick={cancel}>Cancel</button>
            <button
                class="cursor-pointer rounded bg-primary px-3 py-2 text-primary-foreground disabled:opacity-60"
                disabled={!!request || adding}
                onclick={add}
            >
                {adding ? 'Creating code…' : code ? 'New pairing code' : 'Add workstation'}
            </button>
        </div>
    </section>
</dialog>

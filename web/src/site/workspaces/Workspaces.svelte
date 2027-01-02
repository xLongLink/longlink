<script lang="ts">
    import { onDestroy, untrack } from 'svelte';
    import { SvelteMap } from 'svelte/reactivity';

    import Connection from '@/site/dialogs/Connection.svelte';
    import { editorsPath } from '@/site/layouts/navigation';
    import { discover } from '@/site/workspaces/discovery';
    import { Workspace } from '@/site/workspaces/workspace';
    import type { WorkspaceHost } from '@/site/workspaces/workspaces';
    import type { Project, SampleSession, Session } from '@/workbench/browser/session';
    let { host }: { host: WorkspaceHost } = $props();
    const editors = new SvelteMap<string, Workspace>();
    let active = $state.raw<Workspace>();
    let sample = $state.raw<Workspace<SampleSession>>();
    let error = $state('');
    let revision = $state(0);
    const update = () => revision++;
    export function hasDirty() {
        return [...editors.values()].some((editor) => editor.hasDirty?.());
    }
    onDestroy(() => {
        for (const editor of editors.values()) editor.dispose();
    });
    let sampling = $derived(host.home && !host.user);
    let sampleError = $state('');
    $effect(() => {
        if (!sampling) {
            sampleError = '';
            return;
        }
        if (sampleError) return;
        const account = untrack(() => host.account);
        const workspace = new Workspace<SampleSession>('', { account }, update, (message) => {
            sampleError = message;
        });
        sample = workspace;
        return () => {
            workspace.dispose();
            sample = undefined;
        };
    });
    function visible(editor: Workspace) {
        return editor.organization === host.organization;
    }

    function select(editor?: Workspace) {
        active = editor;
        error = '';
    }

    async function connect(origin: string, secret: string, signal: AbortSignal, renew: () => Promise<string>) {
        let editor = editors.get(origin);
        if (editor && !visible(editor)) {
            throw new Error(
                'This server is already open in another organization. Switch organizations to return to it.'
            );
        }
        if (!editor) {
            const { user, organization } = host;
            const workspace = await discover(origin, secret, signal);
            if (signal.aborted || host.user !== user || host.organization !== organization) return;
            editor = open({ origin, secret, workspace, renew });
            editors.set(origin, editor);
        }
        select(editor);
        host.dismiss();
    }

    function open(project: Project) {
        const close = (message = '') => {
            if (editors.get(project.origin) !== editor) return;
            editor.dispose();
            editors.delete(project.origin);
            if (active === editor) active = undefined;
            error = message;
        };
        const session: Session = {
            project,
            account: host.account,
            projects: () => select(),
            connected: (online) => {
                editor.online = online;
                update();
            },
            close: () => {
                if (confirm(`Close ${project.workspace.name}? Unsaved edits will be lost.`)) close();
            }
        };
        const editor = new Workspace(host.organization, session, update, close);
        return editor;
    }

    let current = $derived(
        host.home && host.user && !host.connecting && active && visible(active) ? active : undefined
    );
    let loading = $derived.by(() => {
        revision;
        return (current && !current.ready) || (sample && !sample.ready);
    });
    $effect(() => {
        revision;
        const visibleEditors = [...editors.values()]
            .filter((editor) => visible(editor))
            .map(({ session: { project }, online }) => ({
                name: project.workspace.name,
                origin: project.origin,
                online
            }));
        host.showEditors({
            editors: visibleEditors,
            select: (origin) => {
                const editor = editors.get(origin);
                if (!editor || !visible(editor)) return;
                select(editor);
                if (!host.home || host.connecting) host.navigate(editorsPath(host.organization));
            }
        });

        if (host.home) document.title = host.user ? `${current?.frame.title ?? 'Projects'} | LongLink` : 'LongLink';
        sample?.setVisible(sample.ready);
        for (const editor of editors.values()) {
            editor.setVisible(editor === current && editor.ready);
        }
    });
    function frame(node: HTMLElement, workspace: Workspace | Workspace<SampleSession>) {
        node.append(workspace.frame);
        return { destroy: () => workspace.frame.remove() };
    }
</script>

{#if sample}
    <div class="contents" use:frame={sample}></div>
{/if}
{#if sampling && sampleError}
    <div class="grid h-full place-content-center justify-items-center gap-4 p-6 text-center">
        <p role="alert">{sampleError}</p>
        <button
            class="cursor-pointer rounded bg-primary px-4 py-2 text-primary-foreground"
            onclick={() => (sampleError = '')}
        >
            Retry
        </button>
    </div>
{/if}
{#if host.home && host.user && !current}
    {#if host.connecting}
        {#key host.user + ':' + host.organization}
            <Connection {connect} server={host.server} cancel={host.dismiss} />
        {/key}
    {:else if error}
        <p role="alert" class="p-4 text-destructive">{error}</p>
    {/if}
{/if}
{#if loading}
    <div
        data-workspace-loading
        class="fixed inset-0 z-10 grid place-items-center bg-background"
        role="status"
        aria-label="Loading LongLink"
    >
        <span class="size-20 bg-current"></span>
    </div>
{/if}
{#each editors.values() as editor (editor)}
    <div class="contents" use:frame={editor}></div>
{/each}

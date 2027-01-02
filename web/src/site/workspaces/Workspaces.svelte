<script lang="ts">
    import { onDestroy, untrack } from 'svelte';
    import { SvelteMap } from 'svelte/reactivity';

    import Connection from '@/site/dialogs/Connection.svelte';
    import { editorsPath } from '@/site/layouts/navigation';
    import { discover } from '@/site/workspaces/discovery';
    import { Workspace, type WorkspaceIdentity } from '@/site/workspaces/workspace';
    import type { EditorList, WorkspaceHost } from '@/site/workspaces/workspaces';
    import type { Project, SampleSession, Session } from '@/workbench/browser/session';
    let { host }: { host: WorkspaceHost } = $props();
    const editors = new SvelteMap<string, Workspace>();
    let active = $state.raw<Workspace>();
    let sample = $state.raw<Workspace<SampleSession>>();
    let error = $state('');
    function createWorkspace<T extends Session | SampleSession>(
        identity: WorkspaceIdentity | undefined,
        session: T,
        fail: (message: string) => void
    ) {
        const status = $state({ online: false, ready: false });
        return new Workspace(identity, session, status, fail);
    }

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
        const workspace = createWorkspace<SampleSession>(undefined, { account }, (message) => {
            sampleError = message;
        });
        sample = workspace;
        return () => {
            workspace.dispose();
            sample = undefined;
        };
    });
    function visible(editor: Workspace) {
        return editor.identity?.user === host.user && editor.identity.organization === host.organization;
    }

    function select(editor?: Workspace) {
        active = editor;
        error = '';
    }

    async function connect(
        device: string,
        name: string,
        origin: string,
        signal: AbortSignal,
        authorize: (signal?: AbortSignal) => Promise<string>
    ) {
        let editor = editors.get(origin);
        if (editor) {
            if (!visible(editor) || editor.identity?.device !== device || editor.identity.name !== name) {
                return 'This address is already in use. Close the open project before connecting to another one.';
            }
        } else {
            const { user, organization } = host;
            const stale = () => signal.aborted || host.user !== user || host.organization !== organization;
            const secret = await authorize(signal);
            if (stale()) return;
            const workspace = await discover(origin, secret, signal);
            if (stale()) return;
            editor = open({ user, organization, device, name }, { origin, secret, workspace, renew: authorize });
            editors.set(origin, editor);
        }
        select(editor);
        host.dismiss();
        return undefined;
    }

    function open(identity: WorkspaceIdentity, project: Project) {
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
                editor.status.online = online;
            },
            close: () => {
                if (confirm(`Close ${project.workspace.name}? Unsaved edits will be lost.`)) close();
            }
        };
        const editor = createWorkspace(identity, session, close);
        return editor;
    }

    let current = $derived(
        host.home && host.user && !host.connecting && active && visible(active) ? active : undefined
    );
    let loading = $derived((current && !current.status.ready) || (sample && !sample.status.ready));
    const visibleEditors = $derived(
        [...editors.values()]
            .filter(visible)
            .map(({ session: { project }, status }) => ({
                name: project.workspace.name,
                origin: project.origin,
                online: status.online
            }))
    );
    export const connections: EditorList = {
        get editors() {
            return visibleEditors;
        },
        select(origin) {
            const editor = editors.get(origin);
            if (!editor || !visible(editor)) return;
            select(editor);
            if (!host.home || host.connecting) host.navigate(editorsPath(host.organization));
        }
    };

    $effect(() => {
        if (host.home) document.title = host.user ? `${current?.frame.title ?? 'Projects'} | LongLink` : 'LongLink';
    });
    function frame(node: HTMLElement, workspace: Workspace | Workspace<SampleSession>) {
        node.append(workspace.frame);
        $effect(() => {
            workspace.setVisible((workspace === sample || workspace === current) && workspace.status.ready);
        });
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
        {#key host.user + ':' + host.organization + ':' + host.server}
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

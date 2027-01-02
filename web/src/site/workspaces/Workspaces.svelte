<script lang="ts">
    import { SvelteMap } from 'svelte/reactivity';

    import Connection from '@/site/dialogs/Connection.svelte';
    import { editorsPath } from '@/site/layouts/navigation';
    import type { SidebarModel } from '@/site/layouts/sidebar';
    import { discover, projectAccess } from '@/site/workspaces/discovery';
    import Frame from '@/site/workspaces/Frame.svelte';
    import type { AdvertisedProject, EditorList, WorkspaceHost } from '@/site/workspaces/workspaces';
    import type { Project, Session } from '@/workbench/browser/session';

    type Workspace = {
        title: string;
        session: Omit<Session, 'connected'>;
        status: { online: boolean; hasDirty?: () => boolean };
        fail(message: string): void;
    };
    type Props = {
        host: WorkspaceHost;
        model: Pick<SidebarModel, 'id' | 'route' | 'navigate' | 'organizations'>;
        locked?: boolean;
    };
    let { host, model, locked }: Props = $props();
    const connecting = $derived(!locked && model.route.connecting);
    const editors = new SvelteMap<string, Workspace>();
    let active = $state.raw<Workspace>();
    let error = $state.raw<{ organization: string; message: string }>();

    export function hasDirty() {
        return [...editors.values()].some((editor) => editor.status.hasDirty?.());
    }

    function visible(editor: Workspace) {
        return editor.session.project.organization === model.id;
    }

    function select(editor?: Workspace) {
        active = editor;
        error = undefined;
    }

    async function connect(device: string, project: AdvertisedProject, signal: AbortSignal) {
        const { name } = project;
        const { origin, authorize } = projectAccess(device, project, host.user);
        let editor = editors.get(origin);
        if (editor) {
            const current = editor.session.project;
            if (!visible(editor) || current.device !== device || current.name !== name) {
                return 'This address is already in use. Close the open project before connecting to another one.';
            }
        } else {
            const { user } = host;
            const organization = model.id;
            const stale = () => signal.aborted || host.user !== user || model.id !== organization;
            const secret = await authorize(signal);
            if (stale()) return;
            const workspace = await discover(origin, secret, signal);
            if (stale()) return;
            editor = open({ accountId: user, organization, device, name, origin, secret, workspace, renew: authorize });
            editors.set(origin, editor);
        }
        select(editor);
        host.dismiss();
        return undefined;
    }

    function open(project: Project): Workspace {
        const close = (message = '') => {
            if (editors.get(project.origin) !== editor) return;
            editors.delete(project.origin);
            if (active !== editor) return;
            active = undefined;
            error = message ? { organization: project.organization, message } : undefined;
        };
        const status = $state({ online: false });
        const editor: Workspace = {
            title: `${project.workspace.name} (${new URL(project.origin).host})`,
            status,
            fail: close,
            session: {
                project,
                account: host.account,
                projects: () => select(),
                close: () => {
                    if (confirm(`Close ${project.workspace.name}? Unsaved edits will be lost.`)) close();
                }
            }
        };
        return editor;
    }

    let current = $derived(model.route.workspace && !connecting && active && visible(active) ? active : undefined);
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
        get unavailable() {
            if (model.id || locked) return [];
            return [...editors.values()]
                .filter(({ session }) => !model.organizations.some(({ id }) => id === session.project.organization))
                .map(({ title, session }) => ({ title, close: session.close }));
        },
        get editors() {
            return visibleEditors;
        },
        select(origin) {
            const editor = editors.get(origin);
            if (!editor || !visible(editor)) return;
            select(editor);
            if (!model.route.home || connecting) model.navigate(editorsPath(model.id));
        }
    };

    $effect(() => {
        if (model.route.workspace) document.title = `${current?.title ?? 'Projects'} | LongLink`;
    });
</script>

{#if model.route.workspace && !current}
    {#if connecting}
        {#key model.id + ':' + model.route.server}
            <Connection {connect} server={model.route.server} cancel={host.dismiss} />
        {/key}
    {:else if error?.organization === model.id}
        <p role="alert" class="p-4 text-destructive">{error.message}</p>
    {/if}
{/if}
{#each editors.values() as editor (editor)}
    <Frame {...editor} visible={editor === current} />
{/each}

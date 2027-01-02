<script lang="ts">
    import { onDestroy } from 'svelte';

    import type { SampleSession, Session, WorkspaceWindow } from '@/workbench/browser/session';

    type Props = {
        title: string;
        session: Omit<Session, 'connected'> | SampleSession;
        status?: { online: boolean; hasDirty?: () => boolean };
        visible?: boolean;
        fail(message: string): void;
    };
    let { title, session, status = { online: false }, visible = true, fail }: Props = $props();
    let frame: HTMLIFrameElement;
    let ready = $state(false);
    let generation = 0;
    const timeout = () => window.setTimeout(() => fail('Workspace startup timed out.'), 30000);
    let timer = timeout();
    onDestroy(() => {
        generation++;
        window.clearTimeout(timer);
    });

    $effect(() => {
        if (visible && ready) frame.contentWindow?.focus();
    });

    async function load() {
        const attempt = ++generation;
        ready = false;
        status.online = false;
        status.hasDirty = undefined;
        window.clearTimeout(timer);
        timer = timeout();
        const target = frame.contentWindow as WorkspaceWindow | null;
        if (!target?.startWorkspace) return fail('Could not load the workspace.');
        const current = session;
        try {
            const options =
                'project' in current
                    ? {
                          ...current,
                          projects: () => {
                              if (attempt === generation) current.projects();
                          },
                          close: () => {
                              if (attempt === generation) current.close();
                          },
                          connected: (online: boolean) => {
                              if (attempt === generation) status.online = online;
                          }
                      }
                    : current;
            await target.startWorkspace({
                ...options,
                onReady: ({ hasDirty }) => {
                    if (attempt !== generation) return;
                    status.hasDirty = hasDirty;
                    window.clearTimeout(timer);
                    ready = true;
                }
            });
        } catch (error) {
            if (attempt !== generation) return;
            const message = error && typeof error === 'object' && 'message' in error && error.message;
            fail(typeof message === 'string' && message ? message : 'Could not open the workspace.');
        }
    }
</script>

{#if visible && !ready}
    <div
        data-workspace-loading
        class="fixed inset-0 z-10 grid place-items-center bg-background"
        role="status"
        aria-label="Loading LongLink"
    >
        <span class="size-20 bg-current"></span>
    </div>
{/if}
<iframe
    bind:this={frame}
    data-workspace
    class="fixed inset-0 z-10 size-full border-0"
    {title}
    hidden={!visible || !ready}
    src="/editor/workspace.html"
    onload={load}
></iframe>

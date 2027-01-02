import type { SampleSession, Session, WorkspaceWindow } from '@/workbench/browser/session';

export type WorkspaceIdentity = { user: string; organization: string; device: string; name: string };

export type WorkspaceSession = Omit<Session, 'connected'>;

export class Workspace<T extends WorkspaceSession | SampleSession = WorkspaceSession> {
    readonly frame = document.createElement('iframe');
    hasDirty?: () => boolean;
    private timer?: number;
    private generation = 0;

    constructor(
        readonly identity: WorkspaceIdentity | undefined,
        readonly session: T,
        readonly status: { online: boolean; ready: boolean },
        fail: (message: string) => void
    ) {
        const frame = this.frame;
        frame.dataset.workspace = '';
        frame.className = 'fixed inset-0 z-10 size-full border-0';
        frame.title =
            'project' in session
                ? `${session.project.workspace.name} (${new URL(session.project.origin).host})`
                : 'Sample project';
        frame.hidden = true;
        frame.src = '/editor/workspace.html';
        const timeout = () => window.setTimeout(() => fail('Workspace startup timed out.'), 30000);
        this.timer = timeout();
        frame.onload = async () => {
            const generation = ++this.generation;
            this.status.ready = false;
            this.status.online = false;
            this.hasDirty = undefined;
            window.clearTimeout(this.timer);
            this.timer = timeout();
            const target = frame.contentWindow as WorkspaceWindow | null;
            if (!target?.startWorkspace) return fail('Could not load the workspace.');
            try {
                const current =
                    'project' in session
                        ? {
                              ...session,
                              projects: () => {
                                  if (generation === this.generation) session.projects();
                              },
                              close: () => {
                                  if (generation === this.generation) session.close();
                              },
                              connected: (online: boolean) => {
                                  if (generation === this.generation) this.status.online = online;
                              }
                          }
                        : session;
                await target.startWorkspace({
                    ...current,
                    onReady: ({ hasDirty }) => {
                        if (generation !== this.generation) return;
                        this.hasDirty = hasDirty;
                        window.clearTimeout(this.timer);
                        this.status.ready = true;
                    }
                });
            } catch (error) {
                if (generation !== this.generation) return;
                const message = error && typeof error === 'object' && 'message' in error && error.message;
                fail(typeof message === 'string' && message ? message : 'Could not open the workspace.');
            }
        };
    }

    setVisible(visible: boolean) {
        if (this.frame.hidden === !visible) return;
        this.frame.hidden = !visible;
        if (visible) this.frame.contentWindow?.focus();
    }

    dispose() {
        this.generation++;
        window.clearTimeout(this.timer);
        this.frame.onload = null;
    }
}

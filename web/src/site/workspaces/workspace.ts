import type { Session, WorkspaceWindow } from '@/workbench/browser/session';

export class Workspace {
    readonly element = document.createElement('iframe');
    readonly origin: string;
    readonly name: string;
    readonly organization: string;
    online = false;
    ready = false;
    hasDirty?: () => boolean;
    private timer?: number;
    private generation = 0;

    constructor(
        organization: string,
        session: Omit<Session, 'connected' | 'onReady'>,
        update: () => void,
        fail: (message: string) => void
    ) {
        const { project } = session;
        this.origin = project.origin;
        this.name = project.workspace.name;
        this.organization = organization;
        const frame = this.element;
        frame.dataset.workspace = '';
        frame.title = `${project.workspace.name} (${new URL(project.origin).host})`;
        frame.hidden = true;
        frame.src = '/editor/workspace.html';
        const timeout = () => window.setTimeout(() => fail('Workspace startup timed out.'), 30000);
        this.timer = timeout();
        frame.onload = async () => {
            const generation = ++this.generation;
            this.ready = false;
            this.online = false;
            this.hasDirty = undefined;
            update();
            window.clearTimeout(this.timer);
            this.timer = timeout();
            const target = frame.contentWindow as WorkspaceWindow | null;
            if (!target?.startWorkspace) return fail('Could not load the workspace.');
            try {
                await target.startWorkspace({
                    ...session,
                    projects: () => {
                        if (generation === this.generation) session.projects();
                    },
                    close: () => {
                        if (generation === this.generation) session.close();
                    },
                    connected: (online) => {
                        if (generation !== this.generation) return;
                        this.online = online;
                        update();
                    },
                    onReady: ({ hasDirty }) => {
                        if (generation !== this.generation) return;
                        window.clearTimeout(this.timer);
                        this.hasDirty = hasDirty;
                        this.ready = true;
                        update();
                    }
                });
            } catch (error) {
                if (generation === this.generation)
                    fail(error instanceof Error ? error.message : 'Could not open the workspace.');
            }
        };
    }

    setVisible(visible: boolean) {
        if (this.element.hidden === !visible) return;
        this.element.hidden = !visible;
        if (visible) this.element.contentWindow?.focus();
    }

    dispose() {
        this.generation++;
        window.clearTimeout(this.timer);
        this.element.onload = null;
    }
}

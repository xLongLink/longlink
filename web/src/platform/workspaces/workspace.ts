import type { Project, Session, WorkspaceWindow } from '@/session';

export class Workspace {
    readonly frame = document.createElement('iframe');
    readonly project: Project;
    readonly organization: string;
    online = false;
    ready = false;
    openDraft?: (contents: string) => Promise<void>;
    private timer?: number;
    private generation = 0;

    constructor(organization: string, session: Session, update: () => void, fail: (message: string) => void) {
        const { project } = session;
        this.project = project;
        this.organization = organization;
        const frame = this.frame;
        frame.dataset.workspace = '';
        frame.title = `${project.workspace.name} (${new URL(project.origin).host})`;
        frame.hidden = true;
        frame.src = '/editor/workspace.html';
        const timeout = () => window.setTimeout(() => fail('Workspace startup timed out.'), 30000);
        this.timer = timeout();
        frame.onload = async () => {
            const generation = ++this.generation;
            this.ready = false;
            update();
            window.clearTimeout(this.timer);
            this.timer = timeout();
            const target = frame.contentWindow as WorkspaceWindow | null;
            if (!target?.startWorkspace) return fail('Could not load the workspace.');
            try {
                await target.startWorkspace({
                    ...session,
                    onReady: ({ openDraft }) => {
                        this.openDraft = openDraft;
                        update();
                    }
                });
                if (generation !== this.generation) return;
                window.clearTimeout(this.timer);
                this.ready = true;
                update();
            } catch (error) {
                if (generation === this.generation)
                    fail(error instanceof Error ? error.message : 'Could not open the workspace.');
            }
        };
    }

    dispose() {
        this.generation++;
        window.clearTimeout(this.timer);
        this.frame.onload = null;
    }
}

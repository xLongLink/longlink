import type { Workspace } from './protocol';

export type Project = { origin: string; secret: string; workspace: Workspace };

export interface Session {
    project: Project;
    account: EventTarget & { user?: { name: string; email: string; avatar: string }; signOut(): Promise<void> };
    projects: () => void;
    createSolution: () => void;
    close: () => void;
    connected: (value: boolean) => void;
    onReady?: (hasDirty: () => boolean) => void;
}

export interface WorkspaceWindow extends Window {
    startWorkspace?: (session: Session) => Promise<void>;
}

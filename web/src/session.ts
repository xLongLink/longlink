import type { Workspace } from './protocol';
import type { Solution, SolutionHost } from './solutions/catalog';

export type Project = { origin: string; secret: string; workspace: Workspace };

export interface Session {
    project: Project;
    account: EventTarget & {
        user?: { id: string; name: string; email: string; avatar: string };
        signOut(): Promise<void>;
    };
    projects: () => void;
    solutions?: SolutionHost;
    close: () => void;
    connected: (value: boolean) => void;
    onReady?: (hasDirty: () => boolean) => void;
}

export interface WorkspaceWindow extends Window {
    startWorkspace?: (session: Session) => Promise<void>;
    startSolution?: (solution: Solution) => Promise<void>;
}

import type { Workspace } from './protocol';
import type { Solution, SolutionHost } from './solutions/catalog';

export type Project = { origin: string; secret: string; workspace: Workspace };

export interface NavigationGroup {
    label: string;
    entries: { label: string; href: string; icon: string; current?: boolean }[];
}

export interface Session {
    project: Project;
    account: EventTarget & {
        user?: { id: string; name: string; email: string; avatar: string };
        navigation?: {
            groups: NavigationGroup[];
            organizations: { href: string; name: string }[];
            open(href: string): void;
        };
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

import type { Workspace } from '@/protocol.js';

export type Project = { origin: string; secret: string; workspace: Workspace };

export interface NavigationGroup {
    label: string;
    icon: string;
    entries: { label: string; href: string; icon: string; current?: boolean }[];
}

export interface Session {
    project: Project;
    account: EventTarget & {
        signIn(): void;
        user?: { id: string; name: string; email: string; avatar: string };
        navigation?: {
            groups: NavigationGroup[];
            organizations: { href: string; name: string }[];
            open(href: string): void;
        };
        signOut(): Promise<void>;
    };
    projects: () => void;
    close: () => void;
    connected: (value: boolean) => void;
    onReady?: (editor: { hasDirty(): boolean }) => void;
}

export interface WorkspaceWindow extends Window {
    startWorkspace?: (session: Session) => Promise<void>;
}

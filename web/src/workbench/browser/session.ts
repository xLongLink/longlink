import type { Workspace } from '@/protocol.js';

export type Project = { origin: string; secret: string; workspace: Workspace; renew?: () => Promise<string> };

export interface NavigationGroup {
    label: string;
    icon: string;
    entries: { label: string; href: string; icon: string; current?: boolean }[];
}

export interface Session {
    project: Project;
    account: EventTarget & {
        signIn(): void;
        user?: { id: string; name: string; email: string; avatar: string; fallbackAvatar: string; theme: 'system' | 'light' | 'dark' };
        showMenu(settings: () => void): void;
        preferences?: EventTarget & {
            readonly values: Record<string, unknown>;
            readonly keys: readonly string[];
            change(key: string, value: unknown): void;
        };
        renderProfile(container: HTMLElement): void;
        signOut(): Promise<void>;
    };
    projects: () => void;
    close: () => void;
    connected: (value: boolean) => void;
    onReady?: (editor: { hasDirty(): boolean }) => void;
}

export type SampleSession = Pick<Session, 'account' | 'onReady'> & { openViewer(): void };

export interface WorkspaceWindow extends Window {
    startWorkspace?: (session: Session | SampleSession) => Promise<void>;
}

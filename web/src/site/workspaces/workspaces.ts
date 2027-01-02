import type { Session } from '@/workbench/browser/session';
export interface EditorList {
    editors: { name: string; origin: string; online?: boolean }[];
    select(origin: string): void;
}

export interface WorkspaceHost {
    home: boolean;
    connecting: boolean;
    viewer: boolean;
    organization: string;
    account: Session['account'];
    user: string;
    showEditors(model: EditorList): void;
    dismiss(): void;
    navigate(href: string): void;
}

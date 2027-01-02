import type { Session } from '@/workbench/browser/session';

export interface AdvertisedProject {
    device: string;
    name: string;
    origin: string;
    authorize(signal?: AbortSignal): Promise<string>;
}

export interface EditorList {
    editors: { name: string; origin: string; online?: boolean }[];
    select(origin: string): void;
}

export interface WorkspaceHost {
    home: boolean;
    connecting: boolean;
    server?: string;
    organization: string;
    account: Session['account'];
    user: string;
    dismiss(): void;
    navigate(href: string): void;
}

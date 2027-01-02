import type { z } from 'zod';

import type { zProject } from '@/lib/generated/platform-api-v1/zod.gen';
import type { Session } from '@/workbench/browser/session';

export type AdvertisedProject = z.infer<typeof zProject>;

export interface EditorList {
    readonly unavailable: { title: string; close(): void }[];
    editors: { name: string; origin: string; online?: boolean }[];
    select(origin: string): void;
}

export interface WorkspaceHost {
    account: Session['account'];
    user: string;
    dismiss(): void;
}

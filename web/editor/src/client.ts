import type { PlatformAccount } from './account';
import { open, type Session } from './workbench';

declare global {
    const VSWORK_DEV: boolean;
}

export interface WorkspaceFrame extends HTMLIFrameElement {
    account?: PlatformAccount;
    boot?: (start: (session: Session) => Promise<void>) => void;
    reload?: () => void;
}

// Each workbench owns window-scoped services. Switching keeps those windows alive.
const frame = window.frameElement as WorkspaceFrame | null;
if (frame?.boot) {
    const boot = frame.boot;
    delete frame.boot;
    boot(open);
} else {
    await import('./projects');
    if (VSWORK_DEV) await import('./reload');
}

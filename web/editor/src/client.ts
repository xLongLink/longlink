import type { PlatformAccount } from './account';
import { configurationDefaults, loadEngine, open, type Session } from './workbench';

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
} else if (frame?.id === 'projects-window') {
    const engine = await loadEngine();
    const view = parent.document.querySelector('main')!;
    const style = parent.document.querySelector('#project-styles')!;
    engine.create(document.body, {
        platformAccount: frame.account,
        configurationDefaults,
        workspaceProvider: { trusted: false, open: () => Promise.resolve(false) },
        projectsView: (container: HTMLElement) => {
            const shadow = container.attachShadow({ mode: 'open' });
            shadow.append(style, view);
            view.hidden = false;
        }
    });
} else {
    await import('./projects');
    if (VSWORK_DEV) await import('./reload');
}

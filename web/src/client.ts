import type { WorkspaceWindow } from './session';
import { configurationDefaults, loadEngine, open } from './workbench';

declare const VSWORK_DEV: boolean;

const workspace: WorkspaceWindow = window;
workspace.startWorkspace = open;
workspace.startSolution = async (solution) => {
    const engine = await loadEngine();
    engine.create(document.body, {
        configurationDefaults: {
            ...configurationDefaults,
            'window.restoreWindows': 'none',
            'workbench.editor.editorActionsLocation': 'hidden',
            'workbench.statusBar.visible': false
        },
        solutions: { standalone: solution }
    });
};

if (VSWORK_DEV) {
    const port = new URLSearchParams(location.search).get('solution');
    if (port && /^[1-9]\d{0,4}$/.test(port) && Number(port) <= 65535 && location.hostname === 'localhost') {
        const { solution } = await import('./solutions/catalog');
        await workspace.startSolution(solution('local', 'Local solution', `http://localhost:${port}`, true));
    }
    const updates = new EventSource('./__updates');
    let dirty: (() => boolean) | undefined;
    workspace.startWorkspace = async (session) => {
        await open({
            ...session,
            onReady: (check) => {
                dirty = check;
            }
        });
    };
    updates.onmessage = ({ data }) => {
        if (data !== 'css') {
            if (dirty && !dirty()) location.reload();
            return;
        }
        const sheet = document.querySelector<HTMLLinkElement>('link[href*="workbench.web.main.internal.css"]');
        if (!sheet) return;
        const next = sheet.cloneNode() as HTMLLinkElement;
        next.href = `${sheet.href.split('?')[0]}?${Date.now()}`;
        next.onload = () => sheet.remove();
        sheet.after(next);
    };
    window.addEventListener('pagehide', () => updates.close(), { once: true });
}

import { getGitCommitDate, getVersion } from '@web/scripts/metadata' with { type: 'macro' };

import type { SampleSession, Session, WorkspaceWindow } from '@/workbench/browser/session';

async function open(session: Session | SampleSession) {
    const out = new URL('./out/', location.href).href;
    Object.assign(globalThis, { _VSCODE_FILE_ROOT: out });
    if (import.meta.hot) {
        Object.assign(globalThis, { VSWORK_BUILD: { commit: getVersion(), date: getGitCommitDate() } });
        const workbench = await import('@/workbench/workbench.web.main.internal');
        return workbench.open(session);
    }
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = out + 'workbench/workbench.web.main.internal.css';
    const styles = new Promise<void>((resolve, reject) => {
        style.onload = () => resolve();
        style.onerror = () => reject(new Error('Could not load the workbench stylesheet.'));
        document.head.append(style);
    });
    async function loadWorkbench(): Promise<unknown> {
        // Only production replaces inline messages with localization table indices.
        await import(out + 'nls.messages.js');
        return import(out + 'workbench/workbench.web.main.internal.js');
    }
    const [mod] = await Promise.all([loadWorkbench(), styles]);
    if (!mod || typeof mod !== 'object' || !('open' in mod) || typeof mod.open !== 'function') {
        throw new Error('Could not load the workspace.');
    }
    await mod.open(session);
}

if (location.pathname !== '/editor/workspace.html') {
    await import('@/site/main');
} else {
    const workspace: WorkspaceWindow = window;
    workspace.startWorkspace = open;
    if (import.meta.hot) {
        const state: { dirty?: () => boolean } = import.meta.hot.data;
        const reload = () => {
            if (!state.dirty?.()) location.reload();
        };
        import.meta.hot.accept(reload);
        workspace.startWorkspace = async (session) => {
            await open({
                ...session,
                onReady: (editor) => {
                    state.dirty = editor.hasDirty;
                    session.onReady?.(editor);
                }
            });
        };
    }
}

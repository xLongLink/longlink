import { getGitCommitDate, getVersion } from '@web/scripts/metadata' with { type: 'macro' };

import {
    type SampleSession,
    type Session,
    type SettingsSession,
    workbenchEntry,
    type WorkspaceWindow
} from '@/workbench/browser/session';

async function open(session: Session | SampleSession | SettingsSession) {
    const out = new URL('./out/', location.href).href;
    Object.assign(globalThis, { _VSCODE_FILE_ROOT: out });
    if (import.meta.hot) {
        Object.assign(globalThis, { VSWORK_BUILD: { commit: getVersion(), date: getGitCommitDate() } });
        const workbench = await import('@/workbench/workbench.web.main.internal');
        return workbench.open(session);
    }
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = out + workbenchEntry + '.css';
    const styles = new Promise<void>((resolve, reject) => {
        style.onload = () => resolve();
        style.onerror = () => reject(new Error('Could not load the workbench stylesheet.'));
        document.head.append(style);
    });
    async function loadWorkbench(): Promise<unknown> {
        // Only production replaces inline messages with localization table indices.
        await import(out + 'nls.messages.js');
        return import(out + workbenchEntry + '.js');
    }
    const [mod] = await Promise.all([loadWorkbench(), styles]);
    if (!mod || typeof mod !== 'object' || !('open' in mod) || typeof mod.open !== 'function') {
        throw new Error('Could not load the workspace.');
    }
    const editor: unknown = await mod.open(session);
    if (!editor || typeof editor !== 'object' || !('hasDirty' in editor) || typeof editor.hasDirty !== 'function') {
        throw new Error('Could not start the workspace.');
    }
    const { hasDirty } = editor;
    return { hasDirty: () => Boolean(hasDirty()) };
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
            const editor = await open(session);
            state.dirty = editor.hasDirty;
            return editor;
        };
    }
}

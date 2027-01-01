import type { WorkspaceWindow } from '@/session';
import { open } from '@/workbench';

const workspace: WorkspaceWindow = window;
workspace.startWorkspace = open;

if (import.meta.hot) {
    const state: { dirty?: () => boolean } = import.meta.hot.data;
    const reload = () => {
        if (!state.dirty?.()) location.reload();
    };
    import.meta.hot.accept(reload);
    const updates = new EventSource('./__updates');
    workspace.startWorkspace = async (session) => {
        await open({
            ...session,
            onReady: (editor) => {
                state.dirty = editor.hasDirty;
                session.onReady?.(editor);
            }
        });
    };
    updates.onmessage = ({ data }) => {
        if (data !== 'css') {
            reload();
            return;
        }
        const sheet = document.querySelector<HTMLLinkElement>('link[href*="workbench.web.main.internal.css"]');
        if (!sheet) return;
        const next = sheet.cloneNode() as HTMLLinkElement;
        next.href = `${sheet.href.split('?')[0]}?${Date.now()}`;
        next.onload = () => sheet.remove();
        sheet.after(next);
    };
    const close = () => updates.close();
    window.addEventListener('pagehide', close, { once: true });
    import.meta.hot.dispose(() => {
        window.removeEventListener('pagehide', close);
        close();
    });
}

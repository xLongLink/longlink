import type { WorkspaceWindow } from '@/session';
import { open } from '@/workbench';

declare const VSWORK_DEV: boolean;

const workspace: WorkspaceWindow = window;
workspace.startWorkspace = open;

if (VSWORK_DEV) {
    const updates = new EventSource('./__updates');
    let dirty: (() => boolean) | undefined;
    workspace.startWorkspace = async (session) => {
        await open({
            ...session,
            onReady: (editor) => {
                dirty = editor.hasDirty;
                session.onReady?.(editor);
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

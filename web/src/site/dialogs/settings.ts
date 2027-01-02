import { showDialog } from '@/site/dialogs/dialog';
import type { Session, WorkspaceWindow } from '@/workbench/browser/session';

export function openSettings(account: Session['account'], editorSettings?: () => void) {
    const { user, preferences } = account;
    if (!user || !preferences) return;
    if (editorSettings) return editorSettings();
    showDialog('Settings', (dialog) => {
        dialog.className = 'm-auto h-dvh max-h-none w-screen max-w-none bg-transparent p-0';
        const frame = document.createElement('iframe');
        frame.title = 'Settings';
        frame.className = 'block size-full border-0 [color-scheme:normal]';
        frame.src = '/editor/workspace.html';
        const controller = new AbortController();
        const close = () => dialog.close();
        frame.onload = async () => {
            const target = frame.contentWindow as WorkspaceWindow | null;
            try {
                if (!target?.startWorkspace) throw new Error('Settings unavailable');
                target.addEventListener(
                    'keydown',
                    (event) => {
                        if (event.key === 'Escape' && !event.defaultPrevented) close();
                    },
                    { signal: controller.signal }
                );
                await target.startWorkspace({ account, close });
            } catch {
                if (controller.signal.aborted) return;
                const button = document.createElement('button');
                button.className = 'm-auto block rounded bg-background p-4';
                button.textContent = 'Could not load settings. Close';
                button.onclick = close;
                dialog.replaceChildren(button);
            }
        };
        dialog.append(frame);
        const changed = () => {
            if (account.user?.id !== user.id) dialog.close();
        };
        account.addEventListener('change', changed);
        return () => {
            account.removeEventListener('change', changed);
            controller.abort();
        };
    });
}

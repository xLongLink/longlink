import type { Session, WorkspaceWindow } from '@/workbench/browser/session';

export function openSettings(account: Session['account']) {
    const dialog = document.createElement('dialog');
    dialog.className = 'm-auto h-dvh max-h-none w-screen max-w-none bg-transparent p-0';
    dialog.setAttribute('aria-label', 'Settings');
    const frame = document.createElement('iframe');
    frame.title = 'Settings';
    frame.className = 'block size-full border-0 [color-scheme:normal]';
    frame.src = '/editor/workspace.html';
    const controller = new AbortController();
    dialog.onclose = () => {
        controller.abort();
        dialog.remove();
    };
    frame.onload = async () => {
        const target = frame.contentWindow as WorkspaceWindow | null;
        try {
            if (!target?.startWorkspace) throw new Error('Settings unavailable');
            target.addEventListener(
                'keydown',
                (event) => {
                    if (event.key === 'Escape' && !event.defaultPrevented) dialog.close();
                },
                { signal: controller.signal }
            );
            await target.startWorkspace({ account, close: () => dialog.close() });
        } catch {
            const close = document.createElement('button');
            close.textContent = 'Could not load settings. Close';
            close.className = 'm-auto block rounded bg-background p-4';
            close.onclick = () => dialog.close();
            dialog.replaceChildren(close);
        }
    };
    dialog.append(frame);
    document.body.append(dialog);
    dialog.showModal();
}

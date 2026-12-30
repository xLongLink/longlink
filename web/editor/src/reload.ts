import type { WorkspaceFrame } from './client';

const updates = new EventSource('./__updates');
updates.onmessage = ({ data }) => {
    const frames = [...document.querySelectorAll<WorkspaceFrame>('body > iframe')];
    if (data === 'css') {
        for (const frame of frames) {
            const sheet = frame.contentDocument?.querySelector<HTMLLinkElement>('link[href*="workbench.web.main.internal.css"]');
            if (!sheet) continue;
            const next = sheet.cloneNode() as HTMLLinkElement;
            next.href = `${sheet.href.split('?')[0]}?${Date.now()}`;
            next.onload = () => sheet.remove();
            sheet.after(next);
        }
        return;
    }
    const projects = frames.filter(frame => frame.reload);
    if (!projects.length) {
        location.reload();
        return;
    }
    // Keep the parent alive: it owns the open folder handles and server credentials.
    for (const frame of projects) frame.reload?.();
};

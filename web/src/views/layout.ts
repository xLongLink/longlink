import type { Appearance } from '@/lib/appearance';

import type { runtimeMessageSchema } from './protocol';

/** Updates document appearance without reconciling or remounting the authored View. */
export function renderAppearance(appearance: Appearance) {
    // An absent override lets color-scheme and dark utilities follow the live system preference.
    if (appearance.theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = appearance.theme;
}

export function observeLayout(mount: HTMLElement, port: MessagePort) {
    const observer = new ResizeObserver(() => {
        const height = Math.ceil(mount.getBoundingClientRect().height);
        port.postMessage({ type: 'resize', height: Math.min(1_000_000, Math.max(1, height)) });
    });
    observer.observe(mount);

    let modalDepth = 0;
    let closed = false;
    function modalActivity(open: boolean) {
        if (closed) return;
        const wasOpen = modalDepth > 0;
        modalDepth += open ? 1 : -1;
        const isOpen = modalDepth > 0;
        if (wasOpen !== isOpen) port.postMessage({ type: 'modal', open: isOpen });
    }

    function disconnect() {
        closed = true;
        observer.disconnect();
        port.postMessage({ type: 'modal', open: false });
    }

    return { modalActivity, disconnect };
}

type Message = ReturnType<typeof runtimeMessageSchema.parse>;

export function updateLayout(mount: HTMLElement, { bounds }: Extract<Message, { type: 'modal-layout' }>) {
    mount.style.position = bounds ? 'relative' : '';
    mount.style.left = bounds ? `${bounds.x}px` : '';
    mount.style.top = bounds ? `${bounds.y}px` : '';
    mount.style.width = bounds ? `${bounds.width}px` : '';
}

import { useScrollLock } from '@base-ui/utils/useScrollLock';
import { useLayoutEffect, useRef, type RefObject } from 'react';

function disableBackground(element: HTMLElement) {
    const siblings = new Map<HTMLElement, boolean>();
    const overscroll = new Map<HTMLElement, string>();

    for (const root of [document.documentElement, document.body]) {
        overscroll.set(root, root.style.overscrollBehaviorY);
        root.style.overscrollBehaviorY = 'none';
    }

    // Keep the frame accessible while disabling host controls at every ancestor level.
    let ancestor = element;
    while (ancestor.parentElement && ancestor !== document.body) {
        for (const sibling of ancestor.parentElement.children) {
            if (sibling !== ancestor && sibling instanceof HTMLElement) {
                siblings.set(sibling, sibling.inert);
                sibling.inert = true;
            }
        }
        ancestor = ancestor.parentElement;
    }

    return () => {
        for (const [sibling, inert] of siblings) sibling.inert = inert;
        for (const [root, value] of overscroll) {
            if (root.style.overscrollBehaviorY === 'none') root.style.overscrollBehaviorY = value;
        }
    };
}

export function useModalFrame(modalOpen: boolean, viewPort: RefObject<MessagePort | null>) {
    const frame = useRef<HTMLIFrameElement>(null);

    // Share scroll-lock ownership with native Base UI overlays covering the Platform.
    useScrollLock(modalOpen);

    // Promote the existing frame without reparenting it, which would reload its document and lose View state.
    useLayoutEffect(() => {
        const element = frame.current;
        const port = viewPort.current;

        if (!modalOpen || !element) return;
        const container = element.parentElement;
        if (!container) return;

        const updateLayout = () => {
            const { x, y, width } = container.getBoundingClientRect();
            port?.postMessage({ type: 'modal-layout', bounds: { x, y, width } });
        };

        updateLayout();
        window.addEventListener('resize', updateLayout);
        element.showPopover();
        const restoreBackground = disableBackground(element);

        return () => {
            window.removeEventListener('resize', updateLayout);
            port?.postMessage({ type: 'modal-layout', bounds: null });
            if (element.matches(':popover-open')) element.hidePopover();

            restoreBackground();
        };
    }, [modalOpen, viewPort]);

    return frame;
}

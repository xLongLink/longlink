import { useScrollLock } from '@base-ui/utils/useScrollLock';
import { type RefObject, useLayoutEffect, useRef } from 'react';

import { modalAxes } from '@/views/protocol';

import type { ViewContext } from './sandbox';

function disableBackground(element: HTMLElement) {
    const overscroll = new Map<HTMLElement, string>();

    for (const root of [document.documentElement, document.body]) {
        overscroll.set(root, root.style.overscrollBehaviorY);
        root.style.overscrollBehaviorY = 'none';
    }
    const siblings = disableSiblings(element);

    return () => {
        for (const [sibling, inert] of siblings) sibling.inert = inert;
        for (const [root, value] of overscroll) {
            if (root.style.overscrollBehaviorY === 'none') root.style.overscrollBehaviorY = value;
        }
    };
}

function disableSiblings(element: HTMLElement) {
    const siblings = new Map<HTMLElement, boolean>();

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
    return siblings;
}

function promote(element: HTMLIFrameElement, container: HTMLElement, port: MessagePort) {
    const updateLayout = () => {
        const rect = container.getBoundingClientRect();
        port.postMessage({
            type: 'modal-layout',
            bounds: { [modalAxes.horizontal]: rect.x, [modalAxes.vertical]: rect.y, width: rect.width }
        });
    };

    updateLayout();
    window.addEventListener('resize', updateLayout);
    element.showPopover();
    const restoreBackground = disableBackground(element);

    return () => {
        window.removeEventListener('resize', updateLayout);
        port.postMessage({ type: 'modal-layout', bounds: null });
        if (element.matches(':popover-open')) element.hidePopover();

        restoreBackground();
    };
}

export function useModalFrame(modalOpen: boolean, context: RefObject<ViewContext>) {
    const frame = useRef<HTMLIFrameElement>(null);

    // Share scroll-lock ownership with native Base UI overlays covering the Platform.
    useScrollLock(modalOpen);

    // Promote the existing frame without reparenting it, which would reload its document and lose View state.
    useLayoutEffect(() => {
        const element = frame.current;
        const { connection } = context.current;

        if (!modalOpen || !element || !connection) return;
        const container = element.parentElement;
        if (!container) return;
        return promote(element, container, connection.port);
    }, [modalOpen, context]);

    return frame;
}

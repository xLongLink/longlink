import { afterEach, beforeEach } from 'vitest';

import { hasViewport } from '../../render';

export function setupViewport() {
    if (!hasViewport(window)) throw new Error('Expected happy-dom');
    const viewport = window.happyDOM;
    const initialViewport = { width: window.innerWidth, height: window.innerHeight };
    const initialMotion = viewport.settings.device.prefersReducedMotion;

    beforeEach(() => {
        viewport.settings.device.prefersReducedMotion = 'reduce';
    });

    afterEach(() => {
        viewport.setViewport(initialViewport);
        viewport.settings.device.prefersReducedMotion = initialMotion;
    });
    return viewport;
}

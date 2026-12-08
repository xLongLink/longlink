/// <reference types="es-module-shims" />

import { PendingRequests } from './pending';

const moduleBase = 'https://solution.invalid/views/';
let assetPort: MessagePort | undefined;
const pending = new PendingRequests<string>('Solution module request timed out');

// Configure the packaged shim before it initializes, without a native network fallback.
window.esmsInitOptions = {
    shimMode: true,
    nativePassthrough: false,
    noLoadEventRetriggers: true,
    source: async (url) => {
        if (!url.startsWith(moduleBase)) throw new Error('Modules must belong to the Solution runtime');
        const path = url.slice(moduleBase.length);

        const port = assetPort;

        if (!port) throw new Error('Solution module transport is not ready');
        const id = pending.nextId();
        const source = await pending.request(id, () => port.postMessage({ id, path }));

        return { type: 'js', source, url };
    }
};

/** Receives authenticated Solution modules without fetching executable code from external origins. */
function startModules(event: MessageEvent<unknown>): void {
    if (event.source !== window.parent || event.ports.length !== 2) return;
    const data = event.data;

    if (typeof data !== 'object' || data === null || !('session' in data) || data.session !== window.__VIEW_SESSION__) {
        return;
    }

    window.removeEventListener('message', startModules);
    const port = event.ports[1];
    assetPort = port;

    // Keep module responses on their own channel, separate from application requests.
    port.onmessage = (reply: MessageEvent<unknown>) => {
        const message = reply.data;

        if (typeof message !== 'object' || message === null || !('id' in message) || typeof message.id !== 'number') {
            return;
        }

        const request = pending.take(message.id);

        if (!request) return;

        if ('source' in message && typeof message.source === 'string') request.resolve(message.source);
        else request.reject(new Error('Solution module could not be loaded'));
    };

    // Closing the frame releases every unresolved module request and its deadline.
    window.addEventListener(
        'pagehide',
        () => {
            assetPort = undefined;
            pending.dispose(new Error('View closed'));
            port.close();
        },
        { once: true }
    );

    // Load the module graph before replaying initialization to the application runtime.
    void (async () => {
        try {
            await globalThis.importShim(`${moduleBase}entry.js`);
            window.dispatchEvent(new MessageEvent('message', { source: window.parent, data, ports: [event.ports[0]] }));
        } catch {
            port.postMessage({ type: 'failed' });
        }
    })();
}

window.addEventListener('message', startModules);
window.parent.postMessage(window.__VIEW_SESSION__, '*');

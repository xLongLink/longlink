/// <reference types="es-module-shims" />

import { loadModule } from './module';
import { PendingRequests } from './pending';

const moduleBase = 'https://solution.invalid/views/';
let assetPort: MessagePort | null = null;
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
        const source = await pending.request((id) => port.postMessage({ id, path }));

        return { type: 'js', source, url };
    }
};

/** Receives authenticated Solution modules without fetching executable code from external origins. */
function startModules(event: MessageEvent<unknown>): void {
    if (event.source !== window.parent || event.ports.length !== 2) return;
    const { data } = event;

    if (typeof data !== 'object' || data === null || !('session' in data) || data.session !== window.__VIEW_SESSION__) {
        return;
    }

    window.removeEventListener('message', startModules);
    const [commands, port] = event.ports;
    connectAssets(port);

    // Load the module graph before initializing the application runtime.
    void (async () => {
        try {
            const runtime = (await globalThis.importShim(`${moduleBase}entry.js`)) as typeof import('./runtime');
            if (assetPort !== port) return;
            // Native imports keep local View blobs out of the shim's packaged asset transport.
            await runtime.initialize(data, commands, loadModule);
        } catch {
            if (assetPort === port) port.postMessage({ type: 'failed' });
        }
    })();
}

function connectAssets(port: MessagePort) {
    assetPort = port;

    // Keep module responses on their own channel, separate from application requests.
    const receive = (reply: MessageEvent<unknown>) => {
        const message = reply.data;

        if (typeof message !== 'object' || message === null || !('id' in message) || typeof message.id !== 'number') {
            return;
        }

        const request = pending.take(message.id);

        if (!request) return;

        if ('source' in message && typeof message.source === 'string') request.resolve(message.source);
        else request.reject(new Error('Solution module could not be loaded'));
    };
    port.addEventListener('message', receive);
    port.start();

    // Closing the frame releases every unresolved module request and its deadline.
    window.addEventListener(
        'pagehide',
        () => {
            assetPort = null;
            pending.dispose(new Error('View closed'));
            port.removeEventListener('message', receive);
            port.close();
        },
        { once: true }
    );
}

window.addEventListener('message', startModules);
window.parent.postMessage(window.__VIEW_SESSION__, '*');

import path from 'node:path';
import * as timers from 'node:timers/promises';
import { runInNewContext } from 'node:vm';

import { beforeAll, expect, it, vi } from 'vitest';

let bootstrap = '';

beforeAll(async () => {
    const built = await Bun.build({
        entrypoints: [path.resolve(import.meta.dirname, '../../src/views/bootstrap.ts')],
        format: 'iife'
    });
    bootstrap = await built.outputs[0].text();
}, 30_000);

function bootstrapRuntime() {
    const listeners = new Map<string, (event: unknown) => void>();
    const parent = { postMessage: vi.fn() };
    const assetPort = Object.assign(new EventTarget(), {
        postMessage: vi.fn<(message: { id: number; path: string }) => void>(),
        close: vi.fn(),
        start: vi.fn()
    });
    const operationPort = { postMessage: vi.fn(), close: vi.fn() };
    const sandbox = {
        __VIEW_SESSION__: 'bootstrap-session',
        parent,
        esmsInitOptions: undefined as { source: (url: string) => Promise<{ source: string }> } | undefined,
        addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
        removeEventListener: (type: string) => listeners.delete(type)
    };
    const initialize = vi.fn();
    const importShim = vi.fn(async (url: string) => {
        const options = sandbox.esmsInitOptions;
        if (!options) throw new Error('Shim options must precede runtime loading');
        await options.source(url);
        return { initialize };
    });

    // Act
    runInNewContext(bootstrap, { window: sandbox, importShim, setTimeout, clearTimeout });
    return { initialize, parent, listeners, assetPort, operationPort, sandbox, importShim };
}

type Runtime = ReturnType<typeof bootstrapRuntime>;

function handshake({ parent, importShim, listeners, operationPort, assetPort }: Runtime) {
    // Assert
    expect(parent.postMessage).toHaveBeenCalledWith('bootstrap-session', '*');
    expect(importShim).not.toHaveBeenCalled();
    const receive = listeners.get('message');
    if (!receive) throw new Error('Missing bootstrap handshake');
    receive({ source: {}, ports: [operationPort, assetPort], data: { session: 'bootstrap-session' } });
    receive({ source: parent, ports: [operationPort], data: { session: 'bootstrap-session' } });
    receive({ source: parent, ports: [operationPort, assetPort], data: { session: 'wrong-session' } });
    expect(importShim).not.toHaveBeenCalled();
    return receive;
}

function loadEntry(runtime: Runtime, failed: boolean) {
    const { parent, assetPort, operationPort } = runtime;
    const receive = handshake(runtime);
    // Act
    const data = { session: 'bootstrap-session' };
    receive({ source: parent, ports: [operationPort, assetPort], data });
    const command = assetPort.postMessage.mock.calls.at(0)?.[0];
    if (!command) throw new Error('Missing entry module request');
    const { id } = command;
    assetPort.dispatchEvent(
        new MessageEvent('message', {
            data: failed ? { id, error: 'Unavailable' } : { id, source: 'export const ready = true;' }
        })
    );
    return data;
}

async function settle({ listeners, importShim }: Runtime, earlyClose: boolean, failed: boolean) {
    if (earlyClose) listeners.get('pagehide')?.(new Event('pagehide'));
    await (failed
        ? expect(importShim.mock.results[0]?.value).rejects.toThrow('Solution module could not be loaded')
        : importShim.mock.results[0]?.value);
    await timers.setImmediate();
}

async function checkInitialized(
    { initialize, importShim, operationPort }: Runtime,
    data: ReturnType<typeof loadEntry>
) {
    await vi.waitFor(() => expect(initialize).toHaveBeenCalled());

    // Assert
    expect(importShim).toHaveBeenCalledWith('https://solution.invalid/views/entry.js');
    expect(initialize).toHaveBeenCalledExactlyOnceWith(data, operationPort, expect.anything());
    expect(typeof initialize.mock.calls[0][2]).toBe('function');
    expect(operationPort.postMessage).not.toHaveBeenCalled();
}

async function closePending({ sandbox, listeners, assetPort, operationPort }: Runtime) {
    // Act
    const source = sandbox.esmsInitOptions?.source;
    if (!source) throw new Error('Missing module source hook');
    const pending = source('https://solution.invalid/views/charts.js');
    listeners.get('pagehide')?.(new Event('pagehide'));

    // Assert
    await expect(pending).rejects.toThrow('View closed');
    expect(assetPort.close).toHaveBeenCalledOnce();
    expect(operationPort.close).not.toHaveBeenCalled();
    await expect(source('https://solution.invalid/views/maps.js')).rejects.toThrow(
        'Solution module transport is not ready'
    );
}

function checkEarlyClose({ initialize, assetPort, operationPort }: Runtime) {
    expect(initialize).not.toHaveBeenCalled();
    expect(assetPort.close).toHaveBeenCalledOnce();
    expect(operationPort.postMessage).not.toHaveBeenCalled();
    expect(assetPort.postMessage).not.toHaveBeenCalledWith({ type: 'failed' });
}

function checkFailure({ initialize, assetPort, listeners }: Runtime) {
    expect(initialize).not.toHaveBeenCalled();
    expect(assetPort.postMessage).toHaveBeenCalledWith({ type: 'failed' });
    listeners.get('pagehide')?.(new Event('pagehide'));
}

it.each([
    { earlyClose: false, failed: false },
    { earlyClose: true, failed: false },
    { earlyClose: false, failed: true },
    { earlyClose: true, failed: true }
])('loads the standalone runtime and releases its asset channel: %j', async ({ earlyClose, failed }) => {
    // Arrange
    const runtime = bootstrapRuntime();
    const data = loadEntry(runtime, failed);
    await settle(runtime, earlyClose, failed);

    // Assert
    if (earlyClose) return checkEarlyClose(runtime);
    if (failed) return checkFailure(runtime);
    await checkInitialized(runtime, data);
    await closePending(runtime);
});

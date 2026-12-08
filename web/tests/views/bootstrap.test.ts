import path from 'node:path';
import { build } from 'vite';
import { runInNewContext } from 'node:vm';
import { it, expect, vi } from 'vite-plus/test';

it('runs a standalone bootstrap before runtime imports and releases its separate asset channel', async () => {
    // Arrange
    const built = await build({
        configFile: false,
        publicDir: false,
        logLevel: 'silent',
        build: {
            write: false,
            lib: {
                entry: path.resolve(import.meta.dirname, '../../src/views/bootstrap.ts'),
                formats: ['iife'],
                name: 'ViewBootstrap'
            }
        }
    });
    const result = Array.isArray(built) ? built[0] : built;
    if (!result || !('output' in result)) throw new Error('Missing bootstrap output');
    const chunk = result.output.find((output) => output.type === 'chunk');
    if (!chunk) throw new Error('Missing bootstrap script');

    const listeners = new Map<string, (event: unknown) => void>();
    const parent = { postMessage: vi.fn() };
    const assetPort = {
        postMessage: vi.fn<(message: { id: number; path: string }) => void>(),
        close: vi.fn(),
        onmessage: null as MessagePort['onmessage']
    };
    const operationPort = { postMessage: vi.fn(), close: vi.fn() };
    const sandbox = {
        __VIEW_SESSION__: 'bootstrap-session',
        parent,
        esmsInitOptions: undefined as { source: (url: string) => Promise<{ source: string }> } | undefined,
        addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
        removeEventListener: (type: string) => listeners.delete(type),
        dispatchEvent: vi.fn()
    };
    const importShim = vi.fn(async (url: string) => {
        const options = sandbox.esmsInitOptions;
        if (!options) throw new Error('Shim options must precede runtime loading');
        await options.source(url);
    });

    // Act
    runInNewContext(chunk.code, {
        window: sandbox,
        importShim,
        setTimeout,
        clearTimeout,
        MessageEvent: class {
            constructor(type: string, init: object) {
                Object.assign(this, { type }, init);
            }
        }
    });

    // Assert
    expect(parent.postMessage).toHaveBeenCalledWith('bootstrap-session', '*');
    expect(importShim).not.toHaveBeenCalled();
    const receive = listeners.get('message');
    if (!receive) throw new Error('Missing bootstrap handshake');
    receive({ source: parent, ports: [operationPort, assetPort], data: { session: 'wrong-session' } });
    expect(importShim).not.toHaveBeenCalled();

    // Act
    const data = { session: 'bootstrap-session' };
    receive({ source: parent, ports: [operationPort, assetPort], data });
    const command = assetPort.postMessage.mock.calls[0]?.[0];
    if (!command) throw new Error('Missing entry module request');
    const { id } = command;
    assetPort.onmessage?.call(
        assetPort as unknown as MessagePort,
        new MessageEvent('message', { data: { id, source: 'export const ready = true;' } })
    );
    await vi.waitFor(() => expect(sandbox.dispatchEvent).toHaveBeenCalled());

    // Assert
    expect(importShim).toHaveBeenCalledWith('https://solution.invalid/views/entry.js');
    expect(sandbox.dispatchEvent).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'message', data, ports: [operationPort] })
    );
    expect(operationPort.postMessage).not.toHaveBeenCalled();

    // Act
    const source = sandbox.esmsInitOptions?.source;
    if (!source) throw new Error('Missing module source hook');
    const pending = source('https://solution.invalid/views/charts.js');
    listeners.get('pagehide')?.(undefined);

    // Assert
    await expect(pending).rejects.toThrow('View closed');
    expect(assetPort.close).toHaveBeenCalledOnce();
    expect(operationPort.close).not.toHaveBeenCalled();
    await expect(source('https://solution.invalid/views/maps.js')).rejects.toThrow(
        'Solution module transport is not ready'
    );
});

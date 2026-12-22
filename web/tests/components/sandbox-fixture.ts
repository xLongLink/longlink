import * as workers from 'node:worker_threads';

import { noop } from 'es-toolkit';
import { act } from 'react';
import { expect, vi } from 'vitest';

export async function prepareFrame(mounted: HTMLElement, failTransfer = false) {
    await vi.waitFor(async () => {
        await act(async () => noop());
        expect(mounted.querySelector('iframe')).not.toBeNull();
    });
    const frame = mounted.querySelector('iframe');
    const contentWindow = frame?.contentWindow;

    if (!frame || !contentWindow) throw new Error('Expected prepared sandbox');
    const session = /__VIEW_SESSION__=(?<session>"[^"]+");/u.exec(frame.srcdoc)?.groups?.session;

    if (session === undefined) throw new Error('Expected bootstrap session');
    const transfer = vi.spyOn(contentWindow, 'postMessage').mockImplementation(() => {
        if (failTransfer) throw new Error('Capability transfer failed');
    });
    return {
        frame,
        transfer,
        document: frame.srcdoc,
        async handshake() {
            await act(async () => {
                window.dispatchEvent(
                    new MessageEvent('message', {
                        source: contentWindow,
                        origin: 'null',
                        data: JSON.parse(session) as unknown
                    })
                );
            });
            const calls: readonly (readonly unknown[])[] = transfer.mock.calls;
            return calls;
        },
        [Symbol.dispose]() {
            transfer.mockRestore();
        }
    };
}

export async function connectFrame(frame: Awaited<ReturnType<typeof prepareFrame>>) {
    const calls = await frame.handshake();
    const ports = calls[0]?.[2];
    const transferred: unknown[] = Array.isArray(ports) ? ports : [];
    const [port, messagePort] = transferred;
    if (!(messagePort instanceof workers.MessagePort)) {
        throw new Error('Expected isolated module transport');
    }
    if (!(port instanceof workers.MessagePort)) throw new Error('Expected command transport');
    return { port, messagePort, calls };
}

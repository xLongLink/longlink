import { expect, test, vi } from 'bun:test';
import { Window } from 'happy-dom';
import { workspaceTerminals } from '@/workbench/contrib/terminal/browser/workspaceTerminals.js';

test('only the account that opened a terminal restores it in the same tab', async () => {
    // Arrange
    const origin = 'https://ide.example';
    const credentials = { workspace: 'project', token: 'ticket' };
    const window = new Window({ url: 'https://app.example' });
    const legacy = `vswork.terminal:${origin}/project/old`;
    window.sessionStorage.setItem(legacy, '1');
    const process = { id: 'old', name: 'shell', pid: 42, attached: false, started: 1 };
    const exited = { ...process, id: 'exited' };
    const busy = { ...process, id: 'busy' };
    const send = vi.fn(async () => ({
        processes: [{ ...busy, attached: true }, { ...exited, exit: 0 }, process]
    }));
    const open = (account: string | undefined) =>
        workspaceTerminals(origin, credentials, account, () => ({ send }), {
            async createTerminal({ createPty }) {
                await createPty().start();
            },
            async showInformationMessage() {
                return undefined;
            }
        });
    class Socket extends EventTarget {
        static OPEN = 1;
        readyState = Socket.OPEN;
        send = vi.fn();
        onopen?: () => void;
        constructor() {
            super();
            queueMicrotask(() => this.onopen?.());
        }
    }
    try {
        vi.stubGlobal('window', window);
        vi.stubGlobal('sessionStorage', window.sessionStorage);
        vi.stubGlobal('WebSocket', Socket);
        const first = open('alice');
        expect(first.restoring).toBe(false);
        await first.manager.attach(process);
        await first.manager.attach(exited);
        await first.manager.attach(busy);
        await first.manager.attach({ ...process, id: 'missing' });

        // Act
        const other = open('bob');
        await other.restore();
        const anonymous = open(undefined);
        await anonymous.restore();
        expect(send).not.toHaveBeenCalled();
        const returning = open('alice');
        await returning.restore();

        // Assert
        expect(other.manager.canDetach(process.id)).toBe(false);
        expect(anonymous.manager.canDetach(process.id)).toBe(false);
        expect(returning.manager.canDetach(process.id)).toBe(true);
        expect(returning.manager.canDetach('busy')).toBe(false);
        expect(returning.manager.canDetach('exited')).toBe(false);
        expect(returning.manager.canDetach('missing')).toBe(false);
        expect(send).toHaveBeenCalledTimes(1);
        expect(window.sessionStorage.length).toBe(3);
        expect(window.sessionStorage.getItem(legacy)).toBe('1');
    } finally {
        vi.unstubAllGlobals();
        window.close();
    }
});

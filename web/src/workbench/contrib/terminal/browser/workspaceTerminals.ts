import { Emitter } from '@/base/common/event.js';
import type { IProcessReadyEvent, IShellLaunchConfig } from '@/platform/terminal/common/terminal.js';
import type { Credentials, ProcessRequest, TerminalInput, WorkspaceProcess } from '@/protocol.js';
import type * as workbench from '@/workbench/browser/web.factory.js';
import { type Connection, openSocket } from '@/workbench/services/remote/browser/connection.js';

export function workspaceTerminals(
    origin: string,
    credentials: Credentials,
    accountId: string | undefined,
    connection: () => Pick<Connection, 'send'> | undefined,
    host: Pick<typeof workbench.window, 'createTerminal' | 'showInformationMessage'>
) {
    const prefix = `vswork.terminal:${JSON.stringify([origin, credentials.workspace, accountId])}/`;
    const attached = new Map<string, () => void>();
    let unloading = false;
    // Workbench shutdown disposes terminals synchronously, even before pagehide.
    window.addEventListener(
        'beforeunload',
        () => {
            unloading = true;
            setTimeout(() => {
                unloading = false;
            }, 0);
        },
        { capture: true }
    );
    window.addEventListener(
        'pagehide',
        () => {
            unloading = true;
        },
        { capture: true }
    );
    window.addEventListener('pageshow', () => {
        unloading = false;
    });
    function remember(id: string, keep: boolean) {
        if (!accountId) return;
        try {
            if (keep) sessionStorage.setItem(prefix + id, '1');
            else sessionStorage.removeItem(prefix + id);
        } catch {
            // Manual attachment remains available when tab storage is disabled.
        }
    }
    async function request(action?: ProcessRequest['action'], id?: string) {
        const reply = await connection()?.send({ op: 'processes', path: '', action, id });
        if (!reply || !('processes' in reply)) throw new Error('Workspace processes unavailable.');
        return reply;
    }
    function create(config: IShellLaunchConfig = {}, resumeId?: string) {
        const cwd = typeof config.cwd === 'string' ? config.cwd : config.cwd?.path;
        const write = new Emitter<string>();
        const ready = new Emitter<IProcessReadyEvent>();
        const connected = new Emitter<boolean>();
        const close = new Emitter<number>();
        const id = resumeId ?? crypto.randomUUID();
        let socket: WebSocket | undefined;
        let retry: ReturnType<typeof setTimeout> | undefined;
        let finished = false;
        let started = false;
        let dimensions = { columns: 80, rows: 24 };
        function send(frame: TerminalInput) {
            if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(frame));
        }
        function finish(code: number) {
            if (finished) return;
            finished = true;
            clearTimeout(retry);
            attached.delete(id);
            if (!unloading) remember(id, false);
            close.fire(code);
        }
        function connect(resume: boolean, command?: Credentials['command']) {
            const ws = openSocket(origin, 'terminal', {
                ...credentials,
                command,
                cwd: command ? cwd : undefined,
                session: id,
                resume
            });
            const decoder = new TextDecoder();
            socket = ws;
            ws.binaryType = 'arraybuffer';
            ws.onopen = () => {
                if (finished) return;
                send(dimensions);
                remember(id, true);
                if (resume) write.fire('\x1bc');
                if (!started) {
                    started = true;
                    ready.fire({ pid: -1, cwd: cwd ?? '', windowsPty: undefined });
                }
                connected.fire(true);
            };
            ws.onmessage = (event: MessageEvent<ArrayBuffer>) => {
                if (!finished) write.fire(decoder.decode(event.data, { stream: true }));
            };
            ws.onclose = (event) => {
                if (finished) return;
                if (event.code === 1006 || event.code === 1001) {
                    connected.fire(false);
                    retry = setTimeout(() => connect(true), 1500);
                    return;
                }
                if (event.code !== 1000)
                    write.fire(`\r\nTerminal connection closed (${event.code}). ${event.reason}\r\n`);
                finish(event.code === 1000 && /^\d+$/.test(event.reason) ? Number(event.reason) : 1);
            };
        }
        return {
            onProcessData: write.event,
            onProcessReady: ready.event,
            onProcessExit: close.event,
            onConnectionChange: connected.event,
            async start(): Promise<undefined> {
                const args = typeof config.args === 'string' ? [config.args] : (config.args ?? []);
                const command: Credentials['command'] = config.executable ? [config.executable, ...args] : undefined;
                if (
                    command &&
                    !(await host.showInformationMessage(
                        `Run ${JSON.stringify(command)} in ${JSON.stringify(cwd || credentials.workspace)}?`,
                        'Run'
                    ))
                ) {
                    finish(1);
                    return;
                }
                if (finished) return;
                attached.set(id, () => {
                    socket?.close();
                    finish(0);
                });
                connect(!!resumeId, command);
            },
            input(input: string) {
                send({ input });
            },
            resize(columns: number, rows: number) {
                if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns <= 0 || rows <= 0) return;
                dimensions = { columns, rows };
                send(dimensions);
            },
            shutdown() {
                if (finished) return;
                if (unloading) socket?.close();
                else socket?.close(4001, 'Terminate');
                finish(0);
            }
        };
    }
    function attach(item: WorkspaceProcess) {
        let resumeId: string | undefined = item.id;
        return host.createTerminal({
            name: item.name,
            createPty() {
                const pty = create({}, resumeId);
                resumeId = undefined;
                return pty;
            }
        });
    }
    let keys: string[] = [];
    try {
        if (accountId) keys = Object.keys(sessionStorage).filter((key) => key.startsWith(prefix));
    } catch {
        // Restoration requires tab storage.
    }
    async function restore() {
        if (!keys.length) return;
        const { processes } = await request();
        const byId = new Map(processes.map(item => [item.id, item]));
        for (const key of keys) {
            const id = key.slice(prefix.length);
            const item = byId.get(id);
            if (!item || item.exit !== undefined) remember(id, false);
            else if (!item.attached && !attached.has(id)) await attach(item);
        }
    }
    return {
        create,
        restore,
        restoring: keys.length > 0,
        manager: {
            request,
            attach,
            canDetach: (id: string) => attached.has(id),
            detach: (id: string) => attached.get(id)?.()
        }
    };
}

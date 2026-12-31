import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

import type { ProcessRequest, Reply, WorkspaceProcess } from './protocol';

interface Peer {
    send(data: Uint8Array): number;
    close(code: number, reason: string): void;
}

const capacity = 128 * 1024;

class Session {
    readonly child: Bun.Subprocess;
    readonly started = Date.now();
    readonly ended: Promise<void>;
    private readonly history = Buffer.alloc(capacity);
    private offset = 0;
    private length = 0;
    peer?: Peer;
    exit?: number;
    stopping = false;

    constructor(
        readonly id: string,
        readonly command: string[],
        readonly cwd: string,
        resolveDirectory: (cwd: string) => string
    ) {
        const { HOME, USER, PATH, LANG, SHELL } = Bun.env;
        this.child = Bun.spawn(command, {
            cwd: resolveDirectory(cwd),
            env: { HOME, USER, PATH, LANG, SHELL, TERM: 'xterm-256color' },
            terminal: {
                data: (_, chunk) => {
                    this.peer?.send(chunk);
                    const tail = chunk.subarray(-capacity);
                    const first = Math.min(capacity - this.offset, tail.length);
                    this.history.set(tail.subarray(0, first), this.offset);
                    this.history.set(tail.subarray(first));
                    this.offset = (this.offset + tail.length) % capacity;
                    this.length = Math.min(capacity, this.length + tail.length);
                }
            }
        });
        this.ended = this.child.exited.then((code) => {
            this.exit = code;
            this.child.terminal?.close();
            this.peer?.close(1000, String(code));
            this.peer = undefined;
        });
    }

    output() {
        if (this.length < capacity) return this.history.subarray(0, this.length);
        return Buffer.concat([this.history.subarray(this.offset), this.history.subarray(0, this.offset)]);
    }

    info(metrics: boolean): WorkspaceProcess {
        const pid = this.child.pid;
        const info: WorkspaceProcess = {
            id: this.id,
            name: basename(this.command[0]),
            pid,
            started: this.started,
            attached: !!this.peer,
            exit: this.exit
        };
        if (metrics && this.exit === undefined) {
            try {
                const status = readFileSync(`/proc/${pid}/status`, 'utf8');
                const rss = /^VmRSS:\s+(\d+)/m.exec(status);
                if (rss) info.rssKiB = Number(rss[1]);
                const ns = parseInt(readFileSync(`/proc/${pid}/schedstat`, 'utf8'), 10);
                if (Number.isFinite(ns)) info.cpuMs = Math.floor(ns / 1e6);
            } catch {
                // The process may have exited, or procfs may be restricted.
            }
        }
        return info;
    }

    stop() {
        if (this.exit !== undefined) return;
        // Bun starts a Linux PTY in its own session. Stop children in the same
        // process group as well as the shell that launched a background task.
        try {
            process.kill(-this.child.pid, 'SIGKILL');
        } catch {
            this.child.kill('SIGKILL');
        }
        this.child.terminal?.close();
    }
}

export function createProcesses(resolveDirectory: (cwd: string) => string) {
    const sessions = new Map<string, Session>();
    function start(id: string, command: string[], cwd: string) {
        if (sessions.size >= 32) {
            const finished = [...sessions.values()].find((item) => item.exit !== undefined && !item.stopping);
            if (!finished) throw new Error('Workspace process limit reached.');
            sessions.delete(finished.id);
        }
        const session = new Session(id, command, cwd, resolveDirectory);
        sessions.set(id, session);
        return session;
    }
    return {
        attach(peer: Peer, id: string, resume: boolean, command?: string[], cwd = '') {
            let session = sessions.get(id);
            if (!resume && !session) session = start(id, command ?? [Bun.env.SHELL || '/bin/sh', '-i'], cwd);
            else if (!resume || !session || session.peer || session.stopping || session.exit !== undefined) {
                peer.close(1008, 'Session unavailable');
                return;
            }
            session.peer = peer;
            const history = session.output();
            if (history.length) peer.send(history);
            return session.child.terminal;
        },
        detach(peer: Peer, terminate: boolean) {
            for (const session of sessions.values()) {
                if (session.peer !== peer) continue;
                session.peer = undefined;
                if (terminate) session.stop();
                break;
            }
        },
        async handle(request: ProcessRequest): Promise<Reply> {
            let output: string | undefined;
            if (request.action) {
                const session = sessions.get(request.id ?? '');
                if (!session || session.stopping) return { error: 'Session unavailable.' };
                if (request.action === 'output') output = session.output().toString();
                else {
                    session.stopping = true;
                    session.stop();
                    await session.ended;
                    session.stopping = false;
                    if (request.action === 'restart') {
                        try {
                            sessions.set(session.id, new Session(session.id, session.command, session.cwd, resolveDirectory));
                        } catch {
                            return { error: 'Could not restart process.' };
                        }
                    }
                }
            }
            return { processes: [...sessions.values()].map((item) => item.info(!request.action)), output };
        },
        stop() {
            for (const session of sessions.values()) session.stop();
        }
    };
}

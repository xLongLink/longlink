import type { ChatRequest, Credentials, DiffRequest, FileChange, Operation, Reply, Workspace } from './protocol';
import { editorVersion, isChange, isChat, isDiff, isReply, isWorkspace } from './validators.js';

export function endpoint(address: string) {
    const url = new URL(address);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
        throw new Error('Enter only the server origin, for example https://api.example.com.');
    }
    if (
        url.protocol !== 'https:' &&
        !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    ) {
        throw new Error('Use HTTPS for remote servers.');
    }
    return url.origin;
}

export async function discover(address: string, token: string): Promise<Workspace> {
    const response = await fetch(`${address}/v1/workspace?chats`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8000),
        redirect: 'error'
    });
    if (!response.ok) {
        throw new Error(response.status === 401 ? 'Check your access token.' : 'Cannot load workspace.');
    }
    const data: unknown = await response.json();
    if (!isWorkspace(data)) throw new Error('Invalid workspace response.');
    if (data.editor !== editorVersion) throw new Error('Update longlink-ide and reconnect to open this workspace.');
    return data;
}

export function workspaceChats(origin: string, token: string, mode: Workspace['chats']) {
    if (!mode) return;
    async function request(change?: ChatRequest) {
        const response = await fetch(`${origin}/v1/chats`, {
            method: change ? 'POST' : 'GET',
            headers: { Authorization: `Bearer ${token}` },
            body: change && JSON.stringify(change),
            redirect: 'error',
            signal: AbortSignal.timeout(change?.action === 'agent' ? 690000 : 15000)
        });
        if (response.status === 409) throw new Error('Chat changed elsewhere. Reopen the project to refresh.');
        if (response.status === 403 && change?.action === 'agent') throw new Error('OpenCode is unavailable. Reconnect or save a note.');
        if (response.status === 502) throw new Error('Cannot open the agent worktree. Check the Git repository and branch.');
        if (!response.ok) throw new Error('Cannot access workspace chats.');
        const data: unknown = response.status === 204 ? [] : await response.json();
        const items: unknown[] = Array.isArray(data) ? data : [data];
        if (!items.every(isChat)) throw new Error('Invalid workspace chat.');
        return items;
    }
    return { agent: mode === 'opencode', request };
}

export function openSocket(address: string, channel: 'workspace' | 'terminal', credentials: Credentials) {
    const socket = new WebSocket(`${address.replace(/^http/, 'ws')}/v1/${channel}`);
    socket.addEventListener('open', () => socket.send(JSON.stringify(credentials)), { once: true });
    if (typeof window !== 'undefined') {
        const hide = (event: PageTransitionEvent) => {
            if (!event.persisted) socket.close();
        };
        window.addEventListener('pagehide', hide);
        socket.addEventListener('close', () => window.removeEventListener('pagehide', hide), { once: true });
    }
    return socket;
}

export class WorkspaceError extends Error {
    constructor(
        message: string,
        readonly code?: string
    ) {
        super(message);
    }
}

export type FileRequest = { path: string } & (
    | { op: 'bytes' }
    | { op: 'importSpreadsheet' }
    | { op: 'put'; create: boolean; overwrite: boolean; revision?: string; data: Uint8Array }
);

export class Connection {
    private readonly closed = new AbortController();
    private readonly socket: WebSocket;
    readonly initial: Promise<Reply>;
    private queue: Promise<unknown>;
    onChange?: (path: string, kind: FileChange['kind']) => void;
    private pending?: { resolve: (reply: Reply) => void; reject: (error: Error) => void };

    constructor(private readonly address: string, private readonly credentials: Credentials, onClose: (event: CloseEvent) => void) {
        this.socket = openSocket(address, 'workspace', credentials);
        this.socket.onmessage = (event: MessageEvent<string>) => {
            try {
                const value: unknown = JSON.parse(event.data);
                if (isChange(value)) {
                    this.onChange?.(value.changed, value.kind);
                    return;
                }
                if (!isReply(value)) throw new Error('Unexpected server response.');
                if ('error' in value) throw new WorkspaceError(value.error, value.code);
                this.pending?.resolve(value);
            } catch (error) {
                this.pending?.reject(error instanceof Error ? error : new Error('Invalid response.'));
            }
        };
        this.socket.onclose = (event) => {
            this.closed.abort();
            this.pending?.reject(new Error('Connection closed.'));
            onClose(event);
        };
        this.initial = this.request();
        this.queue = this.initial;
    }

    send(message: Operation, signal?: AbortSignal) {
        if (message.op === 'search') return this.search(message, signal);
        return this.enqueue(() => this.request(message));
    }

    async filmMedia(path: string, revision?: string, draft?: Uint8Array) {
        await this.queue;
        const url = new URL('/v1/file', this.address);
        url.searchParams.set('path', path);
        url.searchParams.set('filmMedia', 'true');
        const headers = new Headers({ Authorization: `Bearer ${this.credentials.token}` });
        if (!draft && revision) headers.set('If-Match', `"${revision}"`);
        const response = await fetch(url, {
            headers, redirect: 'error',
            signal: AbortSignal.any([this.closed.signal, AbortSignal.timeout(15000)]),
            ...(draft && { method: 'POST', body: new Uint8Array(draft) })
        });
        const reply: unknown = await response.json();
        if (!isReply(reply)) throw new Error('Unexpected server response.');
        if ('error' in reply) throw new WorkspaceError(reply.error, reply.code);
        if (!response.ok || !('clips' in reply)) throw new Error('Missing FilmCraft media list.');
        return reply.clips;
    }

    async diff(input: DiffRequest) {
        const response = await fetch(`${this.address}/v1/diff`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${this.credentials.token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(input),
            redirect: 'error',
            signal: AbortSignal.any([this.closed.signal, AbortSignal.timeout(15000)])
        });
        if (!response.ok) throw new Error('Cannot compare documents.');
        const result: unknown = await response.json();
        if (!isDiff(result)) throw new Error('Invalid document comparison.');
        return result;
    }

    private async search(message: Extract<Operation, { op: 'search' }>, signal?: AbortSignal) {
        const signals = [this.closed.signal, AbortSignal.timeout(15000)];
        if (signal) signals.push(signal);
        const response = await fetch(`${this.address}/v1/search`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${this.credentials.token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(message),
            redirect: 'error',
            signal: AbortSignal.any(signals)
        });
        const reply: unknown = await response.json();
        if (!isReply(reply)) throw new Error('Unexpected server response.');
        if ('error' in reply) throw new WorkspaceError(reply.error, reply.code);
        if (!response.ok || !('hits' in reply)) throw new Error('Unexpected server response.');
        return reply;
    }

    private enqueue<T>(run: () => Promise<T>) {
        const result = this.queue.then(run);
        this.queue = result.catch(() => {});
        return result;
    }

    file(message: FileRequest) {
        const transfer = () => this.transfer(message);
        return message.op === 'put' ? this.enqueue(transfer) : this.queue.then(transfer);
    }

    private async transfer(message: FileRequest) {
        const url = new URL('/v1/file', this.address);
        url.searchParams.set('path', message.path);
        const headers = new Headers({ Authorization: `Bearer ${this.credentials.token}` });
        if (message.op === 'importSpreadsheet') url.searchParams.set('xlsx', 'true');
        if (message.op === 'put') {
            url.searchParams.set('create', String(message.create));
            url.searchParams.set('overwrite', String(message.overwrite));
            if (message.revision) headers.set('If-Match', `"${message.revision}"`);
        }
        const response = await fetch(url, {
            headers, redirect: 'error',
            signal: AbortSignal.any([this.closed.signal, AbortSignal.timeout(15000)]),
            ...(message.op === 'put' && { method: 'PUT', body: new Uint8Array(message.data) })
        });
        if (!response.ok) {
            const error: unknown = await response.json().catch(() => null);
            if (isReply(error) && 'error' in error) throw new WorkspaceError(error.error, error.code);
            throw new Error(`File transfer failed (${response.status}).`);
        }
        const revision = /^"([a-f0-9]{64})"$/.exec(response.headers.get('etag') ?? '')?.[1];
        if (!revision) throw new Error('Missing file revision.');
        return { revision, data: new Uint8Array(await response.arrayBuffer()) };
    }

    private async request(message?: Operation) {
        if (this.socket.readyState > WebSocket.OPEN) throw new Error('Workspace unavailable. Try again.');
        const timer = setTimeout(() => this.close(), message?.op === 'git' ? 70000 : 15000);
        try {
            return await new Promise<Reply>((resolve, reject) => {
                this.pending = { resolve, reject };
                if (message) this.socket.send(JSON.stringify(message));
            });
        } finally {
            clearTimeout(timer);
            this.pending = undefined;
        }
    }

    close() {
        this.socket.close();
    }
}

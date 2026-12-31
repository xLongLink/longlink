import type { ChatRequest, Credentials, Operation, Reply, Workspace } from './protocol';
import { isChange, isChat, isReply, isWorkspace } from './validators.js';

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
    const response = await fetch(`${address}/v1/workspace?editor&sessions&chats`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8000),
        redirect: 'error'
    });
    if (!response.ok) {
        throw new Error(response.status === 401 ? 'Check your access token.' : 'Cannot load workspace.');
    }
    const data: unknown = await response.json();
    if (!isWorkspace(data)) throw new Error('Invalid workspace response.');
    if (data.editor !== 2) throw new Error('Update longlink-ide and reconnect to open this workspace.');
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

export class Connection {
    private readonly socket: WebSocket;
    readonly initial: Promise<Reply>;
    private queue: Promise<unknown>;
    onChange?: (path: string, deleted: boolean) => void;
    private pending?: { resolve: (reply: Reply) => void; reject: (error: Error) => void };

    constructor(address: string, credentials: Credentials, onClose: (event: CloseEvent) => void) {
        this.socket = openSocket(address, 'workspace', credentials);
        this.socket.onmessage = (event: MessageEvent<string>) => {
            try {
                const value: unknown = JSON.parse(event.data);
                if (isChange(value)) {
                    this.onChange?.(value.changed, value.deleted);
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
            this.pending?.reject(new Error('Connection closed.'));
            onClose(event);
        };
        this.initial = this.request();
        this.queue = this.initial;
    }

    send(message: Operation) {
        const result = this.queue.then(() => this.request(message));
        this.queue = result.catch(() => {});
        return result;
    }

    private async request(message?: Operation) {
        if (this.socket.readyState > WebSocket.OPEN) throw new Error('Workspace unavailable. Try again.');
        const git = message && ['git', 'stage', 'unstage', 'status'].includes(message.op);
        const timer = setTimeout(() => this.close(), git ? 70000 : 15000);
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

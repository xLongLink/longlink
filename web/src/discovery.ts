import type { Workspace } from './protocol';
import { editorVersion, isWorkspace } from './validators.js';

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

export async function discover(address: string, token: string, signal?: AbortSignal): Promise<Workspace> {
    const timeout = AbortSignal.timeout(8000);
    const response = await fetch(`${address}/v1/workspace?chats`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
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

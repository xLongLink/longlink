import { z } from 'zod';

import { api } from '@/lib/api';
import type { Workspace } from '@/protocol';
import { registry } from '@/site/workspaces/servers';
import type { AdvertisedProject } from '@/site/workspaces/workspaces';
import { editorVersion, isWorkspace } from '@/validators.js';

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

export function projectAccess(device: string, project: AdvertisedProject, account: string) {
    const origin = endpoint(project.origin);
    async function authorize(signal = AbortSignal.timeout(15000)) {
        const result = await api(`${registry}/${device}/access`, 'POST', project, signal, account);
        const ticket = z.string().parse(await result.json());
        const response = await fetch(`${origin}/v1/session`, {
            method: 'POST',
            redirect: 'error',
            credentials: 'omit',
            signal,
            headers: { Authorization: `Bearer ${ticket}` }
        });
        if (!response.ok) throw new Error('Session unavailable.');
        return z.string().parse(await response.json());
    }
    return { origin, authorize };
}

export async function discover(address: string, token: string, signal: AbortSignal): Promise<Workspace> {
    const response = await fetch(`${address}/v1/workspace`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
        redirect: 'error'
    });
    if (!response.ok) {
        throw new Error(response.status === 401 ? 'Check your access token.' : 'Cannot load workspace.');
    }
    const data: unknown = await response.json();
    if (!isWorkspace(data)) throw new Error('Invalid workspace response.');
    if (data.editor !== editorVersion) throw new Error('Update longlink and reconnect to open this workspace.');
    return data;
}

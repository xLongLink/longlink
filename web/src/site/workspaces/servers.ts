import { createContext } from 'svelte';
import { writable } from 'svelte/store';
import { z } from 'zod';

import { api, ApiError, read } from '@/lib/api';
import { zDevice } from '@/lib/generated/platform-api-v1/zod.gen';

export const registry = '/api/v1/workstations';
const devices = z.array(zDevice);
type Snapshot = { servers?: z.infer<typeof devices>; failed: boolean };
export const [getServers, setServers] = createContext<ReturnType<typeof createServers>>();

export function createServers(account: () => string, unauthorized: () => void) {
    let request: AbortController | undefined;
    let refresh: ReturnType<typeof setTimeout> | undefined;
    const { subscribe, update, set } = writable<Snapshot>({ failed: false }, () => {
        void load();
        return () => {
            request?.abort();
            request = undefined;
            clearTimeout(refresh);
            set({ failed: false });
        };
    });

    function schedule() {
        clearTimeout(refresh);
        refresh = setTimeout(load, 10000);
    }

    async function load() {
        request = new AbortController();
        const { signal } = request;
        const servers = await read(registry, devices, signal, account()).catch((error: unknown) =>
            error instanceof ApiError && error.status === 401 ? error : undefined
        );
        if (signal.aborted) return;
        schedule();
        if (servers instanceof ApiError) {
            request = undefined;
            set({ failed: true });
            unauthorized();
            return;
        }
        update((previous) => ({ servers: servers ?? previous.servers, failed: !servers }));
    }

    async function revoke(id: string, signal: AbortSignal) {
        await api(`${registry}/${id}`, 'DELETE', undefined, signal, account());
        if (!request || signal.aborted) return;
        request.abort();
        schedule();
        update((state) => ({ ...state, servers: state.servers?.filter((server) => server.id !== id) }));
    }

    return { subscribe, revoke, account };
}

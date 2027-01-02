import { createContext } from 'svelte';
import { writable } from 'svelte/store';
import { z } from 'zod';

import { api, ApiError, read } from '@/lib/api';
import { zDevice } from '@/lib/generated/platform-api-v1/zod.gen';

export const registry = '/api/v1/workstations';
const devices = z.array(zDevice);
type Snapshot = { servers?: z.infer<typeof devices>; failed: boolean };
export const [getServers, setServers] = createContext<ReturnType<typeof createServers>>();

export function createServers(currentUser: () => string, unauthorized: () => void) {
    let active: ReturnType<typeof poll> | undefined;
    return () => {
        const user = currentUser();
        if (active?.user !== user) {
            active?.stop();
            active = poll(user, currentUser, unauthorized);
        }
        return active;
    };
}

function poll(user: string, currentUser: () => string, unauthorized: () => void) {
    let request: AbortController | undefined;
    let refresh: ReturnType<typeof setTimeout> | undefined;
    let reportedUnauthorized = false;
    const { subscribe, update, set } = writable<Snapshot>({ failed: false }, () => {
        void load();
        return stop;
    });

    function stop() {
        request?.abort();
        request = undefined;
        reportedUnauthorized = false;
        clearTimeout(refresh);
        set({ failed: false });
    }

    function schedule() {
        clearTimeout(refresh);
        refresh = setTimeout(load, 10000);
    }

    async function load() {
        if (!user || user !== currentUser()) return;
        request = new AbortController();
        const { signal } = request;
        const servers = await read(registry, devices, signal).catch((error: unknown) =>
            error instanceof ApiError && error.status === 401 ? error : undefined
        );
        if (signal.aborted || user !== currentUser()) return;
        schedule();
        if (servers instanceof ApiError) {
            request = undefined;
            if (reportedUnauthorized) return;
            reportedUnauthorized = true;
            set({ failed: true });
            unauthorized();
            return;
        }
        reportedUnauthorized = false;
        update((previous) => ({ servers: servers ?? previous.servers, failed: !servers }));
    }

    async function revoke(id: string, signal: AbortSignal) {
        await api(`${registry}/${id}`, 'DELETE', undefined, signal);
        if (!request || user !== currentUser()) return;
        request.abort();
        schedule();
        update((state) => ({ ...state, servers: state.servers?.filter((server) => server.id !== id) }));
    }

    return { user, subscribe, revoke, stop };
}

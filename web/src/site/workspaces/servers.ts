import { z } from 'zod';

import { read } from '@/lib/api';
import { zDevice } from '@/lib/generated/platform-api-v1/zod.gen';

export const registry = '/api/v1/workstations';
export type Server = z.infer<typeof zDevice>;

export function watchServers(update: (servers?: Server[]) => void) {
    const controller = new AbortController();
    const { signal } = controller;
    let refresh: ReturnType<typeof setTimeout>;
    async function load() {
        const servers = await read(registry, z.array(zDevice), signal).catch(() => undefined);
        if (signal.aborted) return;
        update(servers);
        refresh = setTimeout(load, 10000);
    }
    void load();
    return () => {
        controller.abort();
        clearTimeout(refresh);
    };
}

import { useState } from 'react';

import { endpoint } from '../../../editor/src/discovery';

const key = 'vswork.recentServers';

function load(): string[] {
    let saved: unknown;
    try {
        saved = JSON.parse(localStorage.getItem(key) ?? '[]');
    } catch {
        return [];
    }
    if (!Array.isArray(saved)) return [];
    const origins = new Set<string>();
    for (const address of saved) {
        try {
            if (typeof address === 'string' && endpoint(address) === address) origins.add(address);
        } catch {
            // Ignore a malformed entry without losing the remaining servers.
        }
    }
    return [...origins];
}

export function useRecentServers() {
    const [recent, setRecent] = useState(load);

    function save(origins: string[]) {
        setRecent(origins);
        try {
            localStorage.setItem(key, JSON.stringify(origins));
        } catch {
            // Connections also work without persistent storage.
        }
    }

    return {
        recent,
        remember(origin: string) {
            if (!recent.includes(origin)) save([...recent, origin]);
        },
        forget(origin: string) {
            save(recent.filter((value) => value !== origin));
        }
    };
}

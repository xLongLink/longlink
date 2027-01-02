import { endpoint } from '@/site/workspaces/discovery';

const key = 'vswork.recentServers';

export function recentServers(): string[] {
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

export function saveServers(origins: string[]) {
    try {
        localStorage.setItem(key, JSON.stringify(origins));
    } catch {
        // Connections also work without persistent storage.
    }
}

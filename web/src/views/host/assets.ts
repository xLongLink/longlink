import { apiOrigin } from '@/lib/api';
import * as host from '@/views/host';
import type { ViewRuntime } from '@/views/manifest';
import { requestUrl } from '@/views/url';

const MODULE_CACHE_CHARACTERS = 8 * 1024 * 1024;
const MODULE_CACHE_ENTRIES = 128;

async function sha256Hex(bytes: BufferSource): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', bytes);

    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

interface AssetSource {
    base: string;
    runtime: ViewRuntime;
    signal: AbortSignal;
}

async function loadAsset({ base, runtime, signal }: AssetSource, path: string) {
    const url = new URL(requestUrl(base, `views/${path}`), apiOrigin ?? window.location.origin);
    url.searchParams.set('v', runtime.version);
    return await host.load(url.href, { signal });
}

export async function loadKernel(base: string, runtime: ViewRuntime, signal: AbortSignal) {
    const [script, styles] = await Promise.all(
        ['runtime.js', 'runtime.css'].map(async (path) => {
            const response = await loadAsset({ base, runtime, signal }, path);
            return await response.text();
        })
    );
    const content = `${script}\n${styles}\n${JSON.stringify(runtime.modules)}`;
    const version = await sha256Hex(new TextEncoder().encode(content));
    if (version !== runtime.version) throw new Error('The Solution View runtime does not match its manifest');
    return { script, styles, modules: new Map<string, string>() };
}

export type ViewKernel = Awaited<ReturnType<typeof loadKernel>>;

function cacheModule(cache: Map<string, string>, path: string, source: string) {
    if (source.length > MODULE_CACHE_CHARACTERS) return;
    cache.set(path, source);
    let characters = 0;
    for (const value of cache.values()) characters += value.length;
    for (const [key, value] of cache) {
        if (characters <= MODULE_CACHE_CHARACTERS && cache.size <= MODULE_CACHE_ENTRIES) break;
        cache.delete(key);
        characters -= value.length;
    }
}

/** Only verified source is shared across sandboxes. Pending loads belong to one frame. */
export function createModuleLoader(source: AssetSource, cache: Map<string, string>) {
    const { runtime, signal } = source;
    const pending = new Map<string, Promise<string>>();

    async function fetchModule(path: string, expected: string) {
        const response = await loadAsset(source, path);
        const bytes = await response.arrayBuffer();
        const version = await sha256Hex(bytes);
        if (version !== expected) throw new Error('Solution module integrity mismatch');
        signal.throwIfAborted();
        const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        cacheModule(cache, path, text);
        return text;
    }

    function cachedModule(path: string) {
        const cached = cache.get(path);
        if (cached !== undefined) {
            cache.delete(path);
            cache.set(path, cached);
        }
        return cached;
    }

    return async function loadModule(path: string) {
        if (!Object.hasOwn(runtime.modules, path)) throw new Error('Module is not part of the Solution runtime');
        const cached = cachedModule(path);
        if (cached !== undefined) return cached;

        const active = pending.get(path);
        if (active) return await active;

        const load = fetchModule(path, runtime.modules[path]);
        pending.set(path, load);
        try {
            return await load;
        } finally {
            pending.delete(path);
        }
    };
}

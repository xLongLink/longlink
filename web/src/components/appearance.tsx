import type { ReactNode } from 'react';
import { createContext, useLayoutEffect, useMemo, useSyncExternalStore } from 'react';

import {
    type Appearance,
    appearanceCacheKey,
    appearanceSchema,
    defaultAppearance,
    uncachedAppearancePath
} from '@/lib/appearance';

export const AppearanceContext = createContext<Appearance>(defaultAppearance);

/** Observes optional startup data without sharing state between documents. */
function subscribeToCache(notify: () => void) {
    const refresh = (event: StorageEvent) => {
        if (event.key === appearanceCacheKey || event.key === null) notify();
    };

    window.addEventListener('storage', refresh);

    return () => window.removeEventListener('storage', refresh);
}

/** Reads cached preferences without requiring browser storage. */
function readCache() {
    if (uncachedAppearancePath.test(window.location.pathname)) return null;

    try {
        return localStorage.getItem(appearanceCacheKey);
    } catch {
        return null;
    }
}

/** Follows cached personal appearance in isolated Solution hosts. */
export function CachedAppearanceProvider({ children }: { children: ReactNode }) {
    const cache = useSyncExternalStore(subscribeToCache, readCache, () => null);

    // Validate the browser snapshot without changing server markup during hydration.
    const appearance = useMemo(() => {
        try {
            const parsed = appearanceSchema.safeParse(JSON.parse(cache ?? 'null'));

            return parsed.success ? parsed.data : defaultAppearance;
        } catch {
            return defaultAppearance;
        }
    }, [cache]);

    return <AppearanceProvider preference={appearance}>{children}</AppearanceProvider>;
}

/** Applies personal appearance once its owner has resolved the preference. */
export function AppearanceProvider({ children, preference }: { children: ReactNode; preference?: Appearance }) {
    const mode = preference?.theme;

    useLayoutEffect(() => {
        if (!mode) return;

        const root = document.documentElement;
        const { theme } = root.dataset;

        if (mode === 'system') delete root.dataset.theme;
        else root.dataset.theme = mode;

        return () => {
            if (theme === undefined) delete root.dataset.theme;
            else root.dataset.theme = theme;
        };
    }, [mode]);

    return <AppearanceContext value={preference ?? defaultAppearance}>{children}</AppearanceContext>;
}

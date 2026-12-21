import { noop } from 'es-toolkit';
import { useCallback, useSyncExternalStore } from 'react';

/** Observes native media queries without remounting responsive content. */
export function useMediaQuery(query: string) {
    const subscribe = useCallback(
        (notify: () => void) => {
            if (typeof window.matchMedia !== 'function') return noop;
            const media = window.matchMedia(query);
            media.addEventListener('change', notify);

            return () => media.removeEventListener('change', notify);
        },
        [query]
    );

    const getSnapshot = useCallback(() => window.matchMedia?.(query).matches ?? false, [query]);

    return useSyncExternalStore(subscribe, getSnapshot, () => false);
}

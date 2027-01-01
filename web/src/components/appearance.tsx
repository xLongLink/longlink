import type { ReactNode } from 'react';
import { createContext, useLayoutEffect } from 'react';

import { type Appearance, defaultAppearance } from '@/lib/appearance';

export const AppearanceContext = createContext<Appearance>(defaultAppearance);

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

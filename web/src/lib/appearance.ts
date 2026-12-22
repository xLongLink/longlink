import { z } from 'zod';

export const appearanceSchema = z.object({ theme: z.enum(['system', 'light', 'dark']) });

export type Appearance = z.output<typeof appearanceSchema>;

export const defaultAppearance: Appearance = { theme: 'system' };
export const appearanceCacheKey = 'longlink:appearance';
export const uncachedAppearancePath = /^\/(?:login|register|auth)(?:\/|$)/u;
export const marketingPath = /^\/(?:(?:pricing|solutions)\/?)?$/u;

// Restore the saved appearance before the shared stylesheet renders the document.
export const appearanceBootstrap = `(() => {
    try {
        if (${marketingPath}.test(location.pathname) && document.currentScript?.hasAttribute('data-platform')) return;
        if (${uncachedAppearancePath}.test(location.pathname)) return;
        const preference = JSON.parse(localStorage.getItem(${JSON.stringify(appearanceCacheKey)}) || 'null');
        const modes = ${JSON.stringify(appearanceSchema.shape.theme.options)};
        if (!preference || !modes.includes(preference.theme)) return;
        const root = document.documentElement;
        if (preference.theme !== 'system') root.dataset.theme = preference.theme;
    } catch {}
})();`;

/** Discards the previous account's startup preference after a successful logout. */
export function clearAppearanceCache() {
    try {
        localStorage.removeItem(appearanceCacheKey);
    } catch {
        // Appearance remains usable when browser storage is unavailable.
    }
}

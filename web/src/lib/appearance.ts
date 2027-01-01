export const appearanceCacheKey = 'longlink:appearance';

// Restore the saved appearance before the shared stylesheet renders the document.
export const appearanceBootstrap = `(() => {
    try {
        if (!location.pathname.startsWith('/editor')) return;
        const preference = JSON.parse(localStorage.getItem(${JSON.stringify(appearanceCacheKey)}) || 'null');
        if (preference?.theme === 'light' || preference?.theme === 'dark') document.documentElement.dataset.theme = preference.theme;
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

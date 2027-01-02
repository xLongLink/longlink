const appearanceCacheKey = 'longlink:appearance';

// Restore the saved appearance before the shared stylesheet renders the document.
export const appearanceBootstrap = `(() => {
    try {
        const preference = JSON.parse(localStorage.getItem(${JSON.stringify(appearanceCacheKey)}) || 'null');
        if (preference?.theme === 'light' || preference?.theme === 'dark') document.documentElement.dataset.theme = preference.theme;
    } catch {}
})();`;

export function applyAppearance(theme: 'light' | 'dark' | 'system' = 'system') {
    if (theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
    try {
        if (theme === 'system') localStorage.removeItem(appearanceCacheKey);
        else localStorage.setItem(appearanceCacheKey, JSON.stringify({ theme }));
    } catch {
        // Appearance remains usable when browser storage is unavailable.
    }
}

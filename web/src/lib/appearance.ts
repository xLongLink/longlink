const appearanceCacheKey = 'longlink:appearance';

const colors = {
    background: 'editor.background',
    card: 'sideBar.background',
    activity: 'activityBar.background',
    foreground: 'foreground',
    secondary: 'descriptionForeground',
    muted: 'list.inactiveSelectionBackground',
    'row-hover': 'list.hoverBackground',
    selection: 'list.activeSelectionBackground',
    'selection-text': 'list.activeSelectionForeground',
    border: 'widget.border',
    primary: 'button.background',
    'primary-text': 'button.foreground',
    ring: 'focusBorder',
    input: 'input.background',
    title: 'titleBar.activeBackground'
};

export function applyTheme(scheme: 'light' | 'dark', color: (id: string) => string | undefined) {
    for (const [name, id] of Object.entries(colors)) {
        document.documentElement.style.setProperty(`--${scheme}-${name}`, color(id) ?? '');
    }
}

export function resetTheme() {
    for (const name of Object.keys(colors)) {
        document.documentElement.style.removeProperty(`--light-${name}`);
        document.documentElement.style.removeProperty(`--dark-${name}`);
    }
}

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

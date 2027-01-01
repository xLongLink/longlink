/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FileAccess } from '@vswork/core/common/network.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';

import { ExtensionData, IThemeExtensionPoint, migrateThemeSettingsId } from '@/vs/workbench/services/themes/common/workbenchThemeService.js';

interface ThemeDefinition extends IThemeExtensionPoint {
    folder: string;
    name: string;
}

export const themes: ThemeDefinition[] = [
    {
        folder: 'theme-abyss',
        name: 'theme-abyss',
        label: localize('theme.Abyss', 'Abyss'),
        id: 'Abyss',
        uiTheme: 'vs-dark',
        path: './themes/abyss-color-theme.json'
    },
    {
        folder: 'theme-defaults',
        name: 'theme-defaults',
        label: localize('theme.Light 2026', 'Light 2026'),
        id: 'Light 2026',
        uiTheme: 'vs',
        path: './themes/2026-light.json'
    },
    {
        folder: 'theme-defaults',
        name: 'theme-defaults',
        label: localize('theme.Dark 2026', 'Dark 2026'),
        id: 'Dark 2026',
        uiTheme: 'vs-dark',
        path: './themes/2026-dark.json'
    },
    {
        folder: 'theme-defaults',
        name: 'theme-defaults',
        label: localize('theme.Dark+', 'Dark+'),
        id: 'Dark+',
        uiTheme: 'vs-dark',
        path: './themes/dark_plus.json'
    },
    {
        folder: 'theme-defaults',
        name: 'theme-defaults',
        label: localize('theme.Dark Modern', 'Dark Modern'),
        id: 'Dark Modern',
        uiTheme: 'vs-dark',
        path: './themes/dark_modern.json'
    },
    {
        folder: 'theme-defaults',
        name: 'theme-defaults',
        label: localize('theme.Light+', 'Light+'),
        id: 'Light+',
        uiTheme: 'vs',
        path: './themes/light_plus.json'
    },
    {
        folder: 'theme-defaults',
        name: 'theme-defaults',
        label: localize('theme.Light Modern', 'Light Modern'),
        id: 'Light Modern',
        uiTheme: 'vs',
        path: './themes/light_modern.json'
    },
    {
        folder: 'theme-defaults',
        name: 'theme-defaults',
        label: localize('theme.Visual Studio Dark', 'Dark (Visual Studio)'),
        id: 'Visual Studio Dark',
        uiTheme: 'vs-dark',
        path: './themes/dark_vs.json'
    },
    {
        folder: 'theme-defaults',
        name: 'theme-defaults',
        label: localize('theme.Visual Studio Light', 'Light (Visual Studio)'),
        id: 'Visual Studio Light',
        uiTheme: 'vs',
        path: './themes/light_vs.json'
    },
    {
        folder: 'theme-defaults',
        name: 'theme-defaults',
        label: localize('theme.Default High Contrast', 'Dark High Contrast'),
        id: 'Default High Contrast',
        uiTheme: 'hc-black',
        path: './themes/hc_black.json'
    },
    {
        folder: 'theme-defaults',
        name: 'theme-defaults',
        label: localize('theme.Default High Contrast Light', 'Light High Contrast'),
        id: 'Default High Contrast Light',
        uiTheme: 'hc-light',
        path: './themes/hc_light.json'
    },
    {
        folder: 'theme-kimbie-dark',
        name: 'theme-kimbie-dark',
        label: localize('theme.Kimbie Dark', 'Kimbie Dark'),
        id: 'Kimbie Dark',
        uiTheme: 'vs-dark',
        path: './themes/kimbie-dark-color-theme.json'
    },
    {
        folder: 'theme-monokai',
        name: 'theme-monokai',
        label: localize('theme.Monokai', 'Monokai'),
        id: 'Monokai',
        uiTheme: 'vs-dark',
        path: './themes/monokai-color-theme.json'
    },
    {
        folder: 'theme-monokai-dimmed',
        name: 'theme-monokai-dimmed',
        label: localize('theme.Monokai Dimmed', 'Monokai Dimmed'),
        id: 'Monokai Dimmed',
        uiTheme: 'vs-dark',
        path: './themes/dimmed-monokai-color-theme.json'
    },
    {
        folder: 'theme-quietlight',
        name: 'theme-quietlight',
        label: localize('theme.Quiet Light', 'Quiet Light'),
        id: 'Quiet Light',
        uiTheme: 'vs',
        path: './themes/quietlight-color-theme.json'
    },
    {
        folder: 'theme-red',
        name: 'theme-red',
        label: localize('theme.Red', 'Red'),
        id: 'Red',
        uiTheme: 'vs-dark',
        path: './themes/Red-color-theme.json'
    },
    {
        folder: 'theme-solarized-dark',
        name: 'theme-solarized-dark',
        label: localize('theme.Solarized Dark', 'Solarized Dark'),
        id: 'Solarized Dark',
        uiTheme: 'vs-dark',
        path: './themes/solarized-dark-color-theme.json'
    },
    {
        folder: 'theme-solarized-light',
        name: 'theme-solarized-light',
        label: localize('theme.Solarized Light', 'Solarized Light'),
        id: 'Solarized Light',
        uiTheme: 'vs',
        path: './themes/solarized-light-color-theme.json'
    },
    {
        folder: 'theme-tomorrow-night-blue',
        name: 'theme-tomorrow-night-blue',
        label: localize('theme.Tomorrow Night Blue', 'Tomorrow Night Blue'),
        id: 'Tomorrow Night Blue',
        uiTheme: 'vs-dark',
        path: './themes/tomorrow-night-blue-color-theme.json'
    }
];

export const iconThemes: ThemeDefinition[] = [
    {
        folder: 'theme-defaults',
        name: 'theme-defaults',
        label: localize('theme.vs-minimal', 'Minimal (Visual Studio Code)'),
        id: 'vs-minimal',
        path: './fileicons/vs_minimal-icon-theme.json'
    },
    {
        folder: 'theme-modern-icons',
        name: 'vscode-modern-icons',
        label: localize('theme.vscode-modern-icons', 'VS Code Modern Icons'),
        id: 'vscode-modern-icons',
        path: './fileicons/vscode-modern-icons-icon-theme.json'
    },
    {
        folder: 'theme-modern-icons',
        name: 'vscode-modern-icons',
        label: localize('theme.vscode-modern-color-icons', 'VS Code Modern Color Icons'),
        id: 'vscode-modern-color-icons',
        path: './fileicons/vscode-modern-color-icons-icon-theme.json'
    },
    {
        folder: 'theme-seti',
        name: 'vscode-theme-seti',
        label: localize('theme.vs-seti', 'Seti (Visual Studio Code)'),
        id: 'vs-seti',
        path: './icons/vs-seti-icon-theme.json'
    }
];

export class ThemeRegistry<T extends { id: string; settingsId: string | null }> {
    private readonly themes: T[];
    constructor(
        definitions: ThemeDefinition[],
        create: (definition: IThemeExtensionPoint, location: URI, source: ExtensionData) => T,
        private readonly builtInTheme?: T
    ) {
        this.themes = definitions.map((definition) =>
            create(
                definition,
                URI.joinPath(
                    FileAccess.asFileUri('vs/workbench/services/themes/media'),
                    definition.folder,
                    definition.path
                ),
                ExtensionData.fromName('vscode', definition.name, true)
            )
        );
    }

    public findThemeById(themeId: string): T | undefined {
        if (this.builtInTheme && this.builtInTheme.id === themeId) {
            return this.builtInTheme;
        }
        const allThemes = this.getThemes();
        for (const t of allThemes) {
            if (t.id === themeId) {
                return t;
            }
        }
        return undefined;
    }

    public findThemeBySettingsId(settingsId: string | null, defaultSettingsId?: string): T | undefined {
        const migratedId = settingsId ? migrateThemeSettingsId(settingsId) : settingsId;
        if (this.builtInTheme && this.builtInTheme.settingsId === migratedId) {
            return this.builtInTheme;
        }
        const allThemes = this.getThemes();
        let defaultTheme: T | undefined = undefined;
        for (const t of allThemes) {
            if (t.settingsId === migratedId) {
                return t;
            }
            if (t.settingsId === defaultSettingsId) {
                defaultTheme = t;
            }
        }
        return defaultTheme;
    }

    public getThemes(): T[] {
        return this.themes;
    }
}

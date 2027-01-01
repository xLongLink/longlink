/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createStyleSheet } from '@vswork/core/browser/domStylesheets.js';
import { hash } from '@vswork/core/common/hash.js';
import { DisposableStore, IDisposable } from '@vswork/core/common/lifecycle.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { isString } from '@vswork/core/common/types.js';
import { URI } from '@vswork/core/common/uri.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { IExtensionTerminalProfile, ITerminalProfile } from '@vswork/platform/terminal/common/terminal.js';
import { getIconRegistry } from '@vswork/platform/theme/common/iconRegistry.js';
import { ColorScheme, isDark } from '@vswork/platform/theme/common/theme.js';
import { IColorTheme } from '@vswork/platform/theme/common/themeService.js';

import { ITerminalProfileResolverService } from '@/vs/workbench/contrib/terminal/common/terminal.js';
import { ansiColorMap } from '@/vs/workbench/contrib/terminal/common/terminalColorRegistry.js';
import { ITerminalInstance } from '@/vs/workbench/contrib/terminal/browser/terminal.js';

export function getColorClass(colorKey: string): string;
export function getColorClass(profile: ITerminalProfile): string;
export function getColorClass(terminal: ITerminalInstance): string | undefined;
export function getColorClass(extensionTerminalProfile: IExtensionTerminalProfile): string | undefined;
export function getColorClass(
    terminalOrColorKey: ITerminalInstance | IExtensionTerminalProfile | ITerminalProfile | string
): string | undefined {
    let color = undefined;
    if (isString(terminalOrColorKey)) {
        color = terminalOrColorKey;
    } else if (terminalOrColorKey.color) {
        color = terminalOrColorKey.color.replace(/\./g, '_');
    } else if (ThemeIcon.isThemeIcon(terminalOrColorKey.icon) && terminalOrColorKey.icon.color) {
        color = terminalOrColorKey.icon.color.id.replace(/\./g, '_');
    }
    if (color) {
        return `terminal-icon-${color.replace(/\./g, '_')}`;
    }
    return undefined;
}

/**
 * @param includeBright Whether to include the bright ANSI colors, which the appearance items offer but the
 * Change Color... quick pick doesn't.
 */
export function getStandardColors(colorTheme: IColorTheme, includeBright = true): string[] {
    return Object.keys(ansiColorMap).filter(
        (colorKey) => colorTheme.getColor(colorKey) && (includeBright || !colorKey.toLowerCase().includes('bright'))
    );
}

export function createColorStyleElement(colorTheme: IColorTheme): IDisposable {
    const disposable = new DisposableStore();
    const styleElement = createStyleSheet(undefined, undefined, disposable);
    styleElement.textContent = getColorStyleContent(colorTheme);
    return disposable;
}

export function getColorStyleContent(colorTheme: IColorTheme, editor?: boolean): string {
    const standardColors = getStandardColors(colorTheme);
    let css = '';
    for (const colorKey of standardColors) {
        const colorClass = getColorClass(colorKey);
        const color = colorTheme.getColor(colorKey);
        if (color) {
            if (editor) {
                css +=
                    `.monaco-workbench .show-file-icons .predefined-file-icon.terminal-tab.${colorClass}::before,` +
                    `.monaco-workbench .show-file-icons .file-icon.terminal-tab.${colorClass}::before` +
                    `{ color: ${color.toString()} !important; }`;
            } else {
                css +=
                    `.monaco-workbench .${colorClass} .codicon:first-child:not(.codicon-split-horizontal):not(.codicon-trashcan):not(.file-icon)` +
                    `{ color: ${color.toString()} !important; }`;
            }
        }
    }
    return css;
}

export function getUriClasses(
    terminal: ITerminalInstance | IExtensionTerminalProfile | ITerminalProfile,
    colorScheme: ColorScheme,
    extensionContributed?: boolean
): string[] | undefined {
    const icon = terminal.icon;
    if (!icon) {
        return undefined;
    }
    const iconClasses: string[] = [];
    let uri = undefined;

    if (extensionContributed) {
        if (isString(icon) && (icon.startsWith('$(') || getIconRegistry().getIcon(icon))) {
            return iconClasses;
        } else if (isString(icon)) {
            uri = URI.parse(icon);
        }
    }

    if (URI.isUri(icon)) {
        uri = icon;
    } else if (!ThemeIcon.isThemeIcon(icon) && !isString(icon)) {
        uri = isDark(colorScheme) ? icon.dark : icon.light;
    }
    if (uri instanceof URI) {
        const uriIconKey = hash(uri.path).toString(36);
        const className = `terminal-uri-icon-${uriIconKey}`;
        iconClasses.push(className);
        iconClasses.push(`terminal-uri-icon`);
    }
    return iconClasses;
}

export function getIconId(
    accessor: ServicesAccessor,
    terminal: ITerminalInstance | IExtensionTerminalProfile | ITerminalProfile
): string {
    if (isString(terminal.icon)) {
        return terminal.icon;
    }
    if (ThemeIcon.isThemeIcon(terminal.icon)) {
        return terminal.icon.id;
    }
    return accessor.get(ITerminalProfileResolverService).getDefaultIcon().id;
}

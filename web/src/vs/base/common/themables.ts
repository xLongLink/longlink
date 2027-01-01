/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@/vs/base/common/codicons.js';

export type ColorIdentifier = string;

export type IconIdentifier = string;

export interface ThemeColor {
    id: string;
}

export const ThemeColor = (() => {
    function isThemeColor(obj: unknown): obj is ThemeColor {
        return !!obj && typeof obj === 'object' && typeof (<ThemeColor>obj).id === 'string';
    }
    return { isThemeColor } as const;
})();

export function themeColorFromId(id: ColorIdentifier) {
    return { id };
}

export interface ThemeIcon {
    readonly id: string;
    readonly color?: ThemeColor;
}

export const ThemeIcon = (() => {
    const iconNameSegment = '[A-Za-z0-9]+';
    const iconNameExpression = '[A-Za-z0-9-]+';
    const iconModifierExpression = '~[A-Za-z]+';
    const iconNameCharacter = '[A-Za-z0-9~-]';

    const ThemeIconIdRegex = new RegExp(`^(${iconNameExpression})(${iconModifierExpression})?$`);

    function asClassNameArray(icon: ThemeIcon): string[] {
        const match = ThemeIconIdRegex.exec(icon.id);
        if (!match) {
            return asClassNameArray(Codicon.error);
        }
        const [, id, modifier] = match;
        const classNames = ['codicon', 'codicon-' + id];
        if (modifier) {
            classNames.push('codicon-modifier-' + modifier.substring(1));
        }
        return classNames;
    }

    function asClassName(icon: ThemeIcon): string {
        return asClassNameArray(icon).join(' ');
    }

    function asCSSSelector(icon: ThemeIcon): string {
        return '.' + asClassNameArray(icon).join('.');
    }

    function isThemeIcon(obj: unknown): obj is ThemeIcon {
        return (
            !!obj &&
            typeof obj === 'object' &&
            typeof (<ThemeIcon>obj).id === 'string' &&
            (typeof (<ThemeIcon>obj).color === 'undefined' || ThemeColor.isThemeColor((<ThemeIcon>obj).color))
        );
    }

    const _regexFromString = new RegExp(`^\\$\\((${iconNameExpression}(?:${iconModifierExpression})?)\\)$`);

    function fromString(str: string): ThemeIcon | undefined {
        const match = _regexFromString.exec(str);
        if (!match) {
            return undefined;
        }
        const [, name] = match;
        return { id: name };
    }

    function fromId(id: string): ThemeIcon {
        return { id };
    }

    function modify(icon: ThemeIcon, modifier: 'disabled' | 'spin' | undefined): ThemeIcon {
        let id = icon.id;
        const tildeIndex = id.lastIndexOf('~');
        if (tildeIndex !== -1) {
            id = id.substring(0, tildeIndex);
        }
        if (modifier) {
            id = `${id}~${modifier}`;
        }
        return { id };
    }

    function getModifier(icon: ThemeIcon): string | undefined {
        const tildeIndex = icon.id.lastIndexOf('~');
        if (tildeIndex !== -1) {
            return icon.id.substring(tildeIndex + 1);
        }
        return undefined;
    }

    function isEqual(ti1: ThemeIcon, ti2: ThemeIcon): boolean {
        return ti1.id === ti2.id && ti1.color?.id === ti2.color?.id;
    }

    /**
     * Returns whether specified icon is defined and has 'file' ID.
     */
    function isFile(icon: ThemeIcon | undefined): boolean {
        return icon?.id === Codicon.file.id;
    }

    /**
     * Returns whether specified icon is defined and has 'folder' ID.
     */
    function isFolder(icon: ThemeIcon | undefined): boolean {
        return icon?.id === Codicon.folder.id;
    }
    return {
        iconNameSegment,
        iconNameExpression,
        iconModifierExpression,
        iconNameCharacter,
        asClassNameArray,
        asClassName,
        asCSSSelector,
        isThemeIcon,
        fromString,
        fromId,
        modify,
        getModifier,
        isEqual,
        isFile,
        isFolder
    } as const;
})();

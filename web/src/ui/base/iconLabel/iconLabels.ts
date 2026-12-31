/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ThemeIcon } from '@vswork/core/common/themables.js';
import * as dom from '@vswork/core/browser/dom.js';

const labelWithIconsRegex = new RegExp(
    `(\\\\)?\\$\\((${ThemeIcon.iconNameExpression}(?:${ThemeIcon.iconModifierExpression})?)\\)`,
    'g'
);
export function renderLabelWithIcons(
    text: string,
    renderIconsInDefaultColor?: boolean
): Array<HTMLSpanElement | string> {
    const elements = new Array<HTMLSpanElement | string>();
    let match: RegExpExecArray | null;

    let textStart = 0;
    while ((match = labelWithIconsRegex.exec(text)) !== null) {
        const textStop = match.index;
        if (textStart < textStop) {
            elements.push(text.substring(textStart, textStop));
        }
        textStart = textStop + match[0].length;

        const [, escaped, codicon] = match;
        elements.push(escaped ? `$(${codicon})` : renderIcon({ id: codicon }, renderIconsInDefaultColor));
    }

    if (textStart < text.length) {
        elements.push(text.substring(textStart));
    }
    return elements;
}

export function renderIcon(icon: ThemeIcon, renderDefaultColor?: boolean): HTMLSpanElement {
    const node = dom.$(`span`);
    const classes = ThemeIcon.asClassNameArray(icon);
    if (renderDefaultColor) {
        classes.push('codicon-colored');
    }
    node.classList.add(...classes);
    return node;
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Color, RGBA } from '@/vs/base/common/monacoCore.js';
export { Color, RGBA, HSLA, HSVA } from '@/vs/base/common/monacoCore.js';

export function getContrastRatio(first: Color, second: Color): number {
    const a = first.getRelativeLuminance() + 0.05;
    const b = second.getRelativeLuminance() + 0.05;
    return Math.max(a, b) / Math.min(a, b);
}

export function ensureContrast(background: Color, foreground: Color, ratio: number): Color {
    if (getContrastRatio(background, foreground) >= ratio) return foreground;

    function adjust(target: 0 | 255): Color {
        let { r, g, b } = foreground.rgba;
        const step = (value: number) => value + Math.sign(target - value) * Math.ceil(Math.abs(target - value) / 10);
        let result = foreground;
        while (r !== target || g !== target || b !== target) {
            r = step(r);
            g = step(g);
            b = step(b);
            result = new Color(new RGBA(r, g, b));
            if (getContrastRatio(background, result) >= ratio) break;
        }
        return result;
    }

    const darken = foreground.getRelativeLuminance() < background.getRelativeLuminance();
    const first = adjust(darken ? 0 : 255);
    const contrast = getContrastRatio(background, first);
    if (contrast >= ratio) return first;
    const second = adjust(darken ? 255 : 0);
    return contrast > getContrastRatio(background, second) ? first : second;
}

export function blend(foreground: Color, background: Color): Color {
    const fg = foreground.rgba;
    const bg = background.rgba;
    const weight = bg.a * (1 - fg.a);
    const alpha = fg.a + weight;
    if (alpha < 1e-6) return Color.transparent;
    return new Color(
        new RGBA(
            (fg.r * fg.a) / alpha + (bg.r * weight) / alpha,
            (fg.g * fg.a) / alpha + (bg.g * weight) / alpha,
            (fg.b * fg.a) / alpha + (bg.b * weight) / alpha,
            alpha
        )
    );
}

export function flatten(foreground: Color, ...backgrounds: Color[]): Color {
    return [foreground, ...backgrounds].reduceRight((background, color) => {
        const { r, g, b, a } = color.rgba;
        const bg = background.rgba;
        return new Color(new RGBA((1 - a) * bg.r + a * r, (1 - a) * bg.g + a * g, (1 - a) * bg.b + a * b));
    });
}

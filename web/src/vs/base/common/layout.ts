/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { LayoutAnchorMode } from '@/vs/base/common/monacoCore.js';
export { layout, layout2d, LayoutAnchorMode } from '@/vs/base/common/monacoCore.js';

export interface IAnchor {
    x: number;
    y: number;
    width?: number;
    height?: number;
}

export const enum AnchorAlignment {
    LEFT,
    RIGHT
}

export const enum AnchorPosition {
    BELOW,
    ABOVE
}

export const enum AnchorAxisAlignment {
    VERTICAL,
    HORIZONTAL
}

interface IPosition {
    readonly top: number;
    readonly left: number;
}

interface ISize {
    readonly width: number;
    readonly height: number;
}

export interface IRect extends IPosition, ISize {}

export const enum LayoutAnchorPosition {
    Before,
    After
}

export interface ILayoutAnchor {
    offset: number;
    size: number;
    mode?: LayoutAnchorMode; // default: AVOID
    position: LayoutAnchorPosition;
}

export interface ILayoutResult {
    position: number;
    result: 'ok' | 'flipped' | 'overlap';
}

export interface ILayout2DOptions {
    readonly anchorAlignment?: AnchorAlignment; // default: left
    readonly anchorPosition?: AnchorPosition; // default: above
    readonly anchorAxisAlignment?: AnchorAxisAlignment; // default: vertical
}

export interface ILayout2DResult {
    top: number;
    left: number;
    bottom: number;
    right: number;
    anchorAlignment: AnchorAlignment;
    anchorPosition: AnchorPosition;
}

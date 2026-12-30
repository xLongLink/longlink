/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const enum LinePartMetadata {
    IS_WHITESPACE = 1,
    PSEUDO_BEFORE = 2,
    PSEUDO_AFTER = 4,

    IS_WHITESPACE_MASK = IS_WHITESPACE,
    PSEUDO_BEFORE_MASK = PSEUDO_BEFORE,
    PSEUDO_AFTER_MASK = PSEUDO_AFTER
}

export class LinePart {
    _linePartBrand: void = undefined;

    constructor(
        /**
         * last char index of this token (not inclusive).
         */
        public readonly endIndex: number,
        public readonly type: string,
        public readonly metadata: number,
        public readonly containsRTL: boolean
    ) {}

    public isWhitespace(): boolean {
        return !!(this.metadata & LinePartMetadata.IS_WHITESPACE_MASK);
    }

    public isPseudoAfter(): boolean {
        return !!(this.metadata & LinePartMetadata.PSEUDO_AFTER_MASK);
    }
}

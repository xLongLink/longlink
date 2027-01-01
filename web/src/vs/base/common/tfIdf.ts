/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export { TfIdfCalculator, normalizeTfIdfScores } from '@/vs/base/common/monacoCore.js';

export interface TfIdfDocument {
    readonly key: string;
    readonly textChunks: readonly string[];
}

export interface TfIdfScore {
    readonly key: string;
    /**
     * An unbounded number.
     */
    readonly score: number;
}

export interface NormalizedTfIdfScore {
    readonly key: string;
    /**
     * A number between 0 and 1.
     */
    readonly score: number;
}

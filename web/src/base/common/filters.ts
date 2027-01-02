/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as monaco from '@/base/common/monacoCore.js';

export {
    FuzzyScore,
    FuzzyScoreOptions,
    type FuzzyScorer,
    type IFilter,
    type IMatch,
    createMatches,
    emptyMatches,
    isPatternInWord,
    isUpper,
    matchesBaseContiguousSubString,
    matchesCamelCase,
    matchesContiguousSubString,
    matchesFuzzy,
    matchesFuzzy2,
    matchesPrefix,
    matchesSubString,
    or
} from '@/base/common/monacoCore.js';

export function matchesWords(word: string, target: string, contiguous = false): monaco.IMatch[] | null {
    if (!target) {
        return null;
    }
    // Reject impossible command IDs before Monaco explores word boundaries.
    const query = monaco.tryNormalizeToBase(word);
    const text = monaco.tryNormalizeToBase(target);
    let cursor = 0;
    for (let i = 0; i < query.length; i++) {
        const code = query.charCodeAt(i);
        if (monaco.isLowerAsciiLetter(code) || monaco.isAsciiDigit(code)) {
            cursor = text.indexOf(query[i], cursor);
            if (cursor < 0) {
                return null;
            }
        }
        if (++cursor > text.length) {
            return null;
        }
    }
    return monaco.matchesWords(word, target, contiguous);
}

// Monaco 0.58 gives a two-point gap bonus even when the entire candidate
// is a single character. Keep exact-case completions ahead of case variants.
function preserveExactCase(score: monaco.FuzzyScore | undefined, word: string, lower: string, start: number) {
    if (score && word.length === start + 1) {
        const boundary =
            start > 0 &&
            (/[-_. /\\'":$<>()[\]{}\t]/.test(lower[start - 1]) ||
                monaco.isEmojiImprecise(lower.codePointAt(start - 1)!));
        if (word[start] !== lower[start] || boundary) {
            score[0] -= 2;
        }
    }
    return score;
}

export const fuzzyScore: monaco.FuzzyScorer = (pattern, lowPattern, pos, word, lower, start, options) =>
    preserveExactCase(monaco.fuzzyScore(pattern, lowPattern, pos, word, lower, start, options), word, lower, start);

export const fuzzyScoreGracefulAggressive: monaco.FuzzyScorer = (pattern, lowPattern, pos, word, lower, start, options) =>
    preserveExactCase(monaco.fuzzyScoreGracefulAggressive(pattern, lowPattern, pos, word, lower, start, options), word, lower, start);

export function anyScore(pattern: string, lowPattern: string, pos: number, word: string, lower: string, start: number) {
    const score = monaco.anyScore(pattern, lowPattern, pos, word, lower, start);
    return score.length > 2 ? preserveExactCase(score, word, lower, start)! : score;
}

/* SPDX-License-Identifier: MIT */

import type { Position } from '@vswork/editor/common/core/position.js';
import { USUAL_WORD_SEPARATORS } from '@vswork/editor/common/core/wordHelper.js';
import type { ITextModel } from '@vswork/editor/common/model.js';

export function textMatches(model: ITextModel, position: Position) {
    const word = model.getWordAtPosition(position)?.word;
    const matches = word ? model.findMatches(word, false, false, true, USUAL_WORD_SEPARATORS, false) : [];
    return matches.map(({ range }) => ({ range, uri: model.uri }));
}

export function adjacent<T>(items: readonly T[], current: T | undefined, step: 1 | -1): T | undefined {
    if (!items.length) return undefined;
    const index = current === undefined ? -1 : items.indexOf(current);
    if (index < 0) return step === 1 ? items[0] : items.at(-1);
    return items[(index + step + items.length) % items.length];
}

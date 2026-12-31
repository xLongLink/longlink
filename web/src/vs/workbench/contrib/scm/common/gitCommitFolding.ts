/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FoldingRange, FoldingRangeKind } from '@vswork/editor/common/languages.js';
import { ITextModel } from '@vswork/editor/common/model.js';

export function getGitCommitFoldingRanges(model: ITextModel): FoldingRange[] {
    const ranges: FoldingRange[] = [];
    let start = 0;
    let comment = false;
    const last = model.getLineCount();
    for (let line = 1; line <= last + 1; line++) {
        const text = line <= last ? model.getLineContent(line) : '';
        const isComment = text.startsWith('#');
        const isDiff = text.startsWith('diff --git ');
        if (line > last || isComment !== comment || isDiff) {
            if (start && line - start > 1) {
                ranges.push({ start, end: line - 1, kind: comment ? FoldingRangeKind.Comment : undefined });
            }
            start = isComment || isDiff ? line : 0;
            comment = isComment;
        }
    }
    return ranges;
}

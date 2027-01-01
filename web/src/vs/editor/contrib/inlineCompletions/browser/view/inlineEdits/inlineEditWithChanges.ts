/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LineReplacement } from '@/vs/editor/common/core/edits/lineEdit.js';
import { TextEdit } from '@/vs/editor/common/core/edits/textEdit.js';
import { Position } from '@/vs/editor/common/core/position.js';
import { LineRange } from '@/vs/editor/common/core/ranges/lineRange.js';
import { InlineCompletionCommand } from '@/vs/editor/common/languages.js';
import { InlineSuggestionAction, InlineSuggestionItem } from '@/vs/editor/contrib/inlineCompletions/browser/model/inlineSuggestionItem.js';
import { TextModelValueReference } from '@/vs/editor/contrib/inlineCompletions/browser/model/textModelValueReference.js';

export class InlineEditWithChanges {
    // TODO@hediet: Move the next 3 fields into the action
    public get lineEdit(): LineReplacement {
        if (this.action?.kind === 'jumpTo') {
            return new LineReplacement(LineRange.ofLength(this.action.position.lineNumber, 0), []);
        } else if (this.action?.kind === 'edit') {
            return LineReplacement.fromSingleTextEdit(this.edit!.toReplacement(this.originalText), this.originalText);
        }

        return new LineReplacement(new LineRange(1, 1), []);
    }

    public get originalLineRange(): LineRange {
        return this.lineEdit.lineRange;
    }
    public get modifiedLineRange(): LineRange {
        return this.lineEdit.toLineEdit().getNewLineRanges()[0];
    }

    public get displayRange(): LineRange {
        return this.originalText.lineRange.intersect(
            this.originalLineRange.join(
                LineRange.ofLength(this.originalLineRange.startLineNumber, this.lineEdit.newLines.length)
            )
        )!;
    }

    constructor(
        public readonly originalText: TextModelValueReference,
        public readonly action: InlineSuggestionAction | undefined,
        public readonly edit: TextEdit | undefined,
        public readonly cursorPosition: Position,
        public readonly multiCursorPositions: readonly Position[],
        public readonly commands: readonly InlineCompletionCommand[],
        public readonly inlineCompletion: InlineSuggestionItem
    ) {}
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { StringEdit, StringReplacement } from '@/vs/editor/common/core/edits/stringEdit.js';
import { TextEdit, TextReplacement } from '@/vs/editor/common/core/edits/textEdit.js';
import { _setPositionOffsetTransformerDependencies } from '@/vs/editor/common/core/text/positionToOffsetImpl.js';
import { TextLength } from '@/vs/editor/common/core/text/textLength.js';

export { PositionOffsetTransformerBase, PositionOffsetTransformer } from '@/vs/editor/common/core/text/positionToOffsetImpl.js';

_setPositionOffsetTransformerDependencies({
    StringEdit: StringEdit,
    StringReplacement: StringReplacement,
    TextReplacement: TextReplacement,
    TextEdit: TextEdit,
    TextLength: TextLength
});

// TODO@hediet this is dept and needs to go. See https://github.com/microsoft/vscode/issues/251126.
export function ensureDependenciesAreSet(): void {
    // Noop
}

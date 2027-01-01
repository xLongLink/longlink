/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Position } from '@/vs/editor/common/core/position.js';
import { Range } from '@/vs/editor/common/core/range.js';
import { EndOfLinePreference } from '@/vs/editor/common/model.js';

export interface ISimpleModel {
    getLineContent(lineNumber: number): string;
    getLineCount(): number;
    getLineMaxColumn(lineNumber: number): number;
    getValueInRange(range: Range, eol: EndOfLinePreference): string;
    getValueLengthInRange(range: Range, eol: EndOfLinePreference): number;
    modifyPosition(position: Position, offset: number): Position;
}

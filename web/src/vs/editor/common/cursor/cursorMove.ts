/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as types from '@vswork/core/common/types.js';
import { ICommandMetadata } from '@vswork/platform/commands/common/commands.js';

function isCursorMoveArgs(arg: unknown): arg is RawArguments {
    return (
        types.isObject(arg) &&
        'to' in arg &&
        types.isString(arg.to) &&
        (!('select' in arg) || arg.select === undefined || types.isBoolean(arg.select)) &&
        (!('by' in arg) || arg.by === undefined || types.isString(arg.by)) &&
        (!('value' in arg) || arg.value === undefined || types.isNumber(arg.value)) &&
        (!('noHistory' in arg) || arg.noHistory === undefined || types.isBoolean(arg.noHistory))
    );
}

export const metadata: ICommandMetadata = {
    description: 'Move cursor to a logical position in the view',
    args: [
        {
            name: 'Cursor move argument object',
            description: `Property-value pairs that can be passed through this argument:
					* 'to': A mandatory logical position value providing where to move the cursor.
						\`\`\`
						'left', 'right', 'up', 'down', 'prevBlankLine', 'nextBlankLine',
						'wrappedLineStart', 'wrappedLineEnd', 'wrappedLineColumnCenter'
						'wrappedLineFirstNonWhitespaceCharacter', 'wrappedLineLastNonWhitespaceCharacter'
						'viewPortTop', 'viewPortCenter', 'viewPortBottom', 'viewPortIfOutside'
						\`\`\`
					* 'by': Unit to move. Default is computed based on 'to' value.
						\`\`\`
						'line', 'wrappedLine', 'character', 'halfLine', 'foldedLine'
						\`\`\`
						Use 'foldedLine' with 'up'/'down' to move by logical lines while treating each
						folded region as a single step.
					* 'value': Number of units to move. Default is '1'.
					* 'select': If 'true' makes the selection. Default is 'false'.
					* 'noHistory': If 'true' does not add the movement to navigation history. Default is 'false'.
				`,
            constraint: isCursorMoveArgs,
            schema: {
                type: 'object',
                required: ['to'],
                properties: {
                    to: {
                        type: 'string',
                        enum: [
                            'left',
                            'right',
                            'up',
                            'down',
                            'prevBlankLine',
                            'nextBlankLine',
                            'wrappedLineStart',
                            'wrappedLineEnd',
                            'wrappedLineColumnCenter',
                            'wrappedLineFirstNonWhitespaceCharacter',
                            'wrappedLineLastNonWhitespaceCharacter',
                            'viewPortTop',
                            'viewPortCenter',
                            'viewPortBottom',
                            'viewPortIfOutside'
                        ]
                    },
                    by: { type: 'string', enum: ['line', 'wrappedLine', 'character', 'halfLine', 'foldedLine'] },
                    value: { type: 'number', default: 1 },
                    select: { type: 'boolean', default: false },
                    noHistory: { type: 'boolean', default: false }
                }
            }
        }
    ]
};

/**
 * Positions in the view for cursor move command.
 */
export const RawDirection = {
    Left: 'left',
    Right: 'right',
    Up: 'up',
    Down: 'down',

    PrevBlankLine: 'prevBlankLine',
    NextBlankLine: 'nextBlankLine',

    WrappedLineStart: 'wrappedLineStart',
    WrappedLineFirstNonWhitespaceCharacter: 'wrappedLineFirstNonWhitespaceCharacter',
    WrappedLineColumnCenter: 'wrappedLineColumnCenter',
    WrappedLineEnd: 'wrappedLineEnd',
    WrappedLineLastNonWhitespaceCharacter: 'wrappedLineLastNonWhitespaceCharacter',

    ViewPortTop: 'viewPortTop',
    ViewPortCenter: 'viewPortCenter',
    ViewPortBottom: 'viewPortBottom',

    ViewPortIfOutside: 'viewPortIfOutside'
};

/**
 * Units for Cursor move 'by' argument
 */
export const RawUnit = {
    Line: 'line',
    WrappedLine: 'wrappedLine',
    Character: 'character',
    HalfLine: 'halfLine',
    FoldedLine: 'foldedLine'
};

/**
 * Arguments for Cursor move command
 */
export interface RawArguments {
    to: string;
    select?: boolean;
    by?: string;
    value?: number;
    noHistory?: boolean;
}

export function parse(args: Partial<RawArguments>): ParsedArguments | null {
    if (!args.to) {
        // illegal arguments
        return null;
    }

    let direction: Direction;
    switch (args.to) {
        case RawDirection.Left:
            direction = Direction.Left;
            break;
        case RawDirection.Right:
            direction = Direction.Right;
            break;
        case RawDirection.Up:
            direction = Direction.Up;
            break;
        case RawDirection.Down:
            direction = Direction.Down;
            break;
        case RawDirection.PrevBlankLine:
            direction = Direction.PrevBlankLine;
            break;
        case RawDirection.NextBlankLine:
            direction = Direction.NextBlankLine;
            break;
        case RawDirection.WrappedLineStart:
            direction = Direction.WrappedLineStart;
            break;
        case RawDirection.WrappedLineFirstNonWhitespaceCharacter:
            direction = Direction.WrappedLineFirstNonWhitespaceCharacter;
            break;
        case RawDirection.WrappedLineColumnCenter:
            direction = Direction.WrappedLineColumnCenter;
            break;
        case RawDirection.WrappedLineEnd:
            direction = Direction.WrappedLineEnd;
            break;
        case RawDirection.WrappedLineLastNonWhitespaceCharacter:
            direction = Direction.WrappedLineLastNonWhitespaceCharacter;
            break;
        case RawDirection.ViewPortTop:
            direction = Direction.ViewPortTop;
            break;
        case RawDirection.ViewPortBottom:
            direction = Direction.ViewPortBottom;
            break;
        case RawDirection.ViewPortCenter:
            direction = Direction.ViewPortCenter;
            break;
        case RawDirection.ViewPortIfOutside:
            direction = Direction.ViewPortIfOutside;
            break;
        default:
            // illegal arguments
            return null;
    }

    let unit = Unit.None;
    switch (args.by) {
        case RawUnit.Line:
            unit = Unit.Line;
            break;
        case RawUnit.WrappedLine:
            unit = Unit.WrappedLine;
            break;
        case RawUnit.Character:
            unit = Unit.Character;
            break;
        case RawUnit.HalfLine:
            unit = Unit.HalfLine;
            break;
        case RawUnit.FoldedLine:
            unit = Unit.FoldedLine;
            break;
    }

    return {
        direction: direction,
        unit: unit,
        select: !!args.select,
        value: args.value || 1,
        noHistory: !!args.noHistory
    };
}

export interface ParsedArguments {
    direction: Direction;
    unit: Unit;
    select: boolean;
    value: number;
    noHistory: boolean;
}

export interface SimpleMoveArguments {
    direction: SimpleMoveDirection;
    unit: Unit;
    select: boolean;
    value: number;
}

export const enum Direction {
    Left,
    Right,
    Up,
    Down,
    PrevBlankLine,
    NextBlankLine,

    WrappedLineStart,
    WrappedLineFirstNonWhitespaceCharacter,
    WrappedLineColumnCenter,
    WrappedLineEnd,
    WrappedLineLastNonWhitespaceCharacter,

    ViewPortTop,
    ViewPortCenter,
    ViewPortBottom,

    ViewPortIfOutside
}

export type SimpleMoveDirection =
    | Direction.Left
    | Direction.Right
    | Direction.Up
    | Direction.Down
    | Direction.PrevBlankLine
    | Direction.NextBlankLine
    | Direction.WrappedLineStart
    | Direction.WrappedLineFirstNonWhitespaceCharacter
    | Direction.WrappedLineColumnCenter
    | Direction.WrappedLineEnd
    | Direction.WrappedLineLastNonWhitespaceCharacter;

export type ViewportDirection =
    Direction.ViewPortTop | Direction.ViewPortCenter | Direction.ViewPortBottom | Direction.ViewPortIfOutside;

export const enum Unit {
    None,
    Line,
    WrappedLine,
    Character,
    HalfLine,
    FoldedLine
}

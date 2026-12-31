/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as types from '@vswork/core/common/types.js';
import { ICommandMetadata } from '@vswork/platform/commands/common/commands.js';

const isEditorScrollArgs = function (arg: unknown): boolean {
    if (!types.isObject(arg)) {
        return false;
    }

    const scrollArg: RawArguments = arg as RawArguments;

    if (!types.isString(scrollArg.to)) {
        return false;
    }

    if (!types.isUndefined(scrollArg.by) && !types.isString(scrollArg.by)) {
        return false;
    }

    if (!types.isUndefined(scrollArg.value) && !types.isNumber(scrollArg.value)) {
        return false;
    }

    if (!types.isUndefined(scrollArg.revealCursor) && !types.isBoolean(scrollArg.revealCursor)) {
        return false;
    }

    return true;
};

export const metadata: ICommandMetadata = {
    description: 'Scroll editor in the given direction',
    args: [
        {
            name: 'Editor scroll argument object',
            description: `Property-value pairs that can be passed through this argument:
					* 'to': A mandatory direction value.
						\`\`\`
						'up', 'down'
						\`\`\`
					* 'by': Unit to move. Default is computed based on 'to' value.
						\`\`\`
						'line', 'wrappedLine', 'page', 'halfPage', 'editor'
						\`\`\`
					* 'value': Number of units to move. Default is '1'.
					* 'revealCursor': If 'true' reveals the cursor if it is outside view port.
				`,
            constraint: isEditorScrollArgs,
            schema: {
                type: 'object',
                required: ['to'],
                properties: {
                    to: { type: 'string', enum: ['up', 'down'] },
                    by: { type: 'string', enum: ['line', 'wrappedLine', 'page', 'halfPage', 'editor'] },
                    value: { type: 'number', default: 1 },
                    revealCursor: { type: 'boolean' }
                }
            }
        }
    ]
};

/**
 * Directions in the view for editor scroll command.
 */
export const RawDirection = { Up: 'up', Right: 'right', Down: 'down', Left: 'left' };

/**
 * Units for editor scroll 'by' argument
 */
export const RawUnit = {
    Line: 'line',
    WrappedLine: 'wrappedLine',
    Page: 'page',
    HalfPage: 'halfPage',
    Editor: 'editor',
    Column: 'column'
};

/**
 * Arguments for editor scroll command
 */
export interface RawArguments {
    to: string;
    by?: string;
    value?: number;
    revealCursor?: boolean;
    select?: boolean;
}

export function parse(args: Partial<RawArguments>): ParsedArguments | null {
    let direction: Direction;
    switch (args.to) {
        case RawDirection.Up:
            direction = Direction.Up;
            break;
        case RawDirection.Right:
            direction = Direction.Right;
            break;
        case RawDirection.Down:
            direction = Direction.Down;
            break;
        case RawDirection.Left:
            direction = Direction.Left;
            break;
        default:
            // Illegal arguments
            return null;
    }

    let unit: Unit;
    switch (args.by) {
        case RawUnit.Line:
            unit = Unit.Line;
            break;
        case RawUnit.WrappedLine:
            unit = Unit.WrappedLine;
            break;
        case RawUnit.Page:
            unit = Unit.Page;
            break;
        case RawUnit.HalfPage:
            unit = Unit.HalfPage;
            break;
        case RawUnit.Editor:
            unit = Unit.Editor;
            break;
        case RawUnit.Column:
            unit = Unit.Column;
            break;
        default:
            unit = Unit.WrappedLine;
    }

    const value = Math.floor(args.value || 1);
    const revealCursor = !!args.revealCursor;

    return { direction: direction, unit: unit, value: value, revealCursor: revealCursor, select: !!args.select };
}

export interface ParsedArguments {
    direction: Direction;
    unit: Unit;
    value: number;
    revealCursor: boolean;
    select: boolean;
}

export const enum Direction {
    Up = 1,
    Right = 2,
    Down = 3,
    Left = 4
}

export const enum Unit {
    Line = 1,
    WrappedLine = 2,
    Page = 3,
    HalfPage = 4,
    Editor = 5,
    Column = 6
}

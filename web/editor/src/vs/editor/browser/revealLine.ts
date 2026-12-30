/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as types from '@vswork/core/common/types.js';
import { ICommandMetadata } from '@vswork/platform/commands/common/commands.js';

const isRevealLineArgs = function (arg: unknown): boolean {
    if (!types.isObject(arg)) {
        return false;
    }

    const reveaLineArg: RawArguments = arg;

    if (!types.isNumber(reveaLineArg.lineNumber) && !types.isString(reveaLineArg.lineNumber)) {
        return false;
    }

    if (!types.isUndefined(reveaLineArg.at) && !types.isString(reveaLineArg.at)) {
        return false;
    }

    return true;
};

export const metadata: ICommandMetadata = {
    description: 'Reveal the given line at the given logical position',
    args: [
        {
            name: 'Reveal line argument object',
            description: `Property-value pairs that can be passed through this argument:
					* 'lineNumber': A mandatory line number value.
					* 'at': Logical position at which line has to be revealed.
						\`\`\`
						'top', 'center', 'bottom'
						\`\`\`
				`,
            constraint: isRevealLineArgs,
            schema: {
                type: 'object',
                required: ['lineNumber'],
                properties: {
                    lineNumber: { type: ['number', 'string'] },
                    at: { type: 'string', enum: ['top', 'center', 'bottom'] }
                }
            }
        }
    ]
};

/**
 * Arguments for reveal line command
 */
export interface RawArguments {
    lineNumber?: number | string;
    at?: string;
}

/**
 * Values for reveal line 'at' argument
 */
export const RawAtArgument = { Top: 'top', Center: 'center', Bottom: 'bottom' };

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DefaultLinesDiffComputer } from '@/editor/common/diff/defaultLinesDiffComputer/defaultLinesDiffComputer.js';
import { getExternalLinesDiffComputer } from '@/editor/common/diff/externalLinesDiffComputer.js';
import { LegacyLinesDiffComputer } from '@/editor/common/diff/legacyLinesDiffComputer.js';
import { ILinesDiffComputer } from '@/editor/common/diff/linesDiffComputer.js';

export const linesDiffComputers = {
    getLegacy: () => new LegacyLinesDiffComputer(),
    getDefault: () => new DefaultLinesDiffComputer(),
    getAdvancedExternal: () => getExternalLinesDiffComputer(false),
    getAdvancedWasm: () => getExternalLinesDiffComputer(true)
} satisfies Record<string, () => ILinesDiffComputer | Promise<ILinesDiffComputer>>;

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomPath } from '../../../src/vs/base/common/extpath.js';
import { join } from '../../../src/vs/base/common/path.js';
import * as testUtils from '../common/testUtils.js';

export function getRandomTestPath(tmpdir: string, ...segments: string[]): string {
    return randomPath(join(tmpdir, ...segments));
}

export import flakySuite = testUtils.flakySuite;

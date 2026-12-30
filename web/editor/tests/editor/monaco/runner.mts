/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $ } from 'bun';

for (const browser of ['chromium', 'firefox']) {
    await $`BROWSER=${browser} bun test ./monaco.test.ts --timeout 20000`;
}

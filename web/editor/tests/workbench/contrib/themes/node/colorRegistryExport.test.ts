/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Color } from '@vswork/core/common/color.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { Extensions, IColorRegistry } from '@vswork/platform/theme/common/colorRegistry.js';

suite('ColorRegistry', () => {
    if (process.env.VSCODE_COLOR_REGISTRY_EXPORT) {
        test('exports', () => {
            const themingRegistry = Registry.as<IColorRegistry>(Extensions.ColorContribution);
            const colors = themingRegistry.getColors();
            const replacer = (_key: string, value: unknown) =>
                value instanceof Color ? Color.Format.CSS.formatHexA(value) : value;
            console.log(`#colors:${JSON.stringify(colors, replacer)}\n`);
        });
    }

    ensureNoDisposablesAreLeakedInTestSuite();
});

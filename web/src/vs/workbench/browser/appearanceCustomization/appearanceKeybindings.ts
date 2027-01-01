/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCode } from '@/vs/base/common/keyCodes.js';
import { RawContextKey } from '@/vs/platform/contextkey/common/contextkey.js';
import { KeybindingsRegistry, KeybindingWeight } from '@/vs/platform/keybinding/common/keybindingsRegistry.js';

export const hexInputFocused = new RawContextKey<boolean>('appearanceCustomizationHexInputFocus', false);
// Let the field handle Escape before its containing modal's close command.
KeybindingsRegistry.registerKeybindingRule({
    id: '',
    primary: KeyCode.Escape,
    when: hexInputFocused,
    weight: KeybindingWeight.WorkbenchContrib + 20
});

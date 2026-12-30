/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { InputMode } from '@vswork/editor/common/inputMode.js';
import { Categories } from '@vswork/platform/action/common/actionCommonCategories.js';
import { Action2, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';

export class ToggleOvertypeInsertMode extends Action2 {
    constructor() {
        super({
            id: 'editor.action.toggleOvertypeInsertMode',
            title: {
                ...localize2('toggleOvertypeInsertMode', 'Toggle Overtype/Insert Mode'),
                mnemonicTitle: localize(
                    { key: 'mitoggleOvertypeInsertMode', comment: ['&& denotes a mnemonic'] },
                    '&&Toggle Overtype/Insert Mode'
                )
            },
            metadata: {
                description: localize2('toggleOvertypeMode.description', 'Toggle between overtype and insert mode')
            },
            keybinding: {
                weight: KeybindingWeight.WorkbenchContrib,
                primary: KeyCode.Insert,
                mac: { primary: KeyMod.Alt | KeyMod.CtrlCmd | KeyCode.KeyO }
            },
            f1: true,
            category: Categories.View
        });
    }

    override run(_accessor: ServicesAccessor): Promise<void> {
        const oldInputMode = InputMode.getInputMode();
        const newInputMode = oldInputMode === 'insert' ? 'overtype' : 'insert';
        InputMode.setInputMode(newInputMode);
        return Promise.resolve();
    }
}

registerAction2(ToggleOvertypeInsertMode);

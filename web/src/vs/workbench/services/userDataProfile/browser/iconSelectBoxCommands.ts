/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { WorkbenchIconSelectBox } from '@/ui/workbench/services/userDataProfile/iconSelectBox.js';
import { CommandsRegistry } from '@/vs/platform/commands/common/commands.js';

for (const [id, handler] of [
    ['iconSelectBox.focusUp', (box: WorkbenchIconSelectBox) => box.focusPreviousRow()],
    ['iconSelectBox.focusDown', (box: WorkbenchIconSelectBox) => box.focusNextRow()],
    ['iconSelectBox.focusNext', (box: WorkbenchIconSelectBox) => box.focusNext()],
    ['iconSelectBox.focusPrevious', (box: WorkbenchIconSelectBox) => box.focusPrevious()],
    ['iconSelectBox.focusFirst', (box: WorkbenchIconSelectBox) => box.focusFirst()],
    ['iconSelectBox.focusLast', (box: WorkbenchIconSelectBox) => box.focusLast()],
    [
        'iconSelectBox.selectFocused',
        (box: WorkbenchIconSelectBox) => {
            const index = box.getFocus()[0];
            if (index !== undefined) {
                box.setSelection(index);
            }
        }
    ]
] as const) {
    CommandsRegistry.registerCommand(id, () => {
        const box = WorkbenchIconSelectBox.getFocusedWidget();
        if (box) {
            handler(box);
        }
    });
}

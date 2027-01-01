/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@/vs/base/common/async.js';
import { Emitter } from '@/vs/base/common/event.js';
import { KeyCode, KeyMod } from '@/vs/base/common/keyCodes.js';
import { localize2 } from '@/vs/nls.js';
import { Action2, registerAction2 } from '@/vs/platform/actions/common/actions.js';
import { IsWebContext } from '@/vs/platform/contextkey/common/contextkeys.js';
import { KeybindingWeight } from '@/vs/platform/keybinding/common/keybindingsRegistry.js';

// This is a bit complex due to the issue https://github.com/microsoft/vscode/issues/205836
let focusMenuBarEmitter: Emitter<void> | undefined = undefined;
export function enableFocusMenuBarAction(): Emitter<void> {
    if (!focusMenuBarEmitter) {
        focusMenuBarEmitter = new Emitter<void>();

        registerAction2(
            class extends Action2 {
                constructor() {
                    super({
                        id: `workbench.actions.menubar.focus`,
                        title: localize2('focusMenu', 'Focus Application Menu'),
                        keybinding: {
                            primary: KeyMod.Alt | KeyCode.F10,
                            weight: KeybindingWeight.WorkbenchContrib,
                            when: IsWebContext
                        },
                        f1: true
                    });
                }

                run(): Promise<void> {
                    return asPromise(() => {
                        focusMenuBarEmitter?.fire();
                    });
                }
            }
        );
    }

    return focusMenuBarEmitter;
}

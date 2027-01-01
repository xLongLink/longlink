/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import * as nls from '@vswork/core/nls.js';
import { Action2, MenuId, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';

import * as Constants from '@/vs/workbench/contrib/search/common/constants.js';

//#region Actions
registerAction2(
    class ShowAllSymbolsAction extends Action2 {
        static readonly ID = 'workbench.action.showAllSymbols';
        static readonly LABEL = nls.localize('showTriggerActions', 'Go to Symbol in Workspace...');
        static readonly ALL_SYMBOLS_PREFIX = '#';

        constructor() {
            super({
                id: Constants.SearchCommandIds.ShowAllSymbolsActionId,
                title: {
                    ...nls.localize2('showTriggerActions', 'Go to Symbol in Workspace...'),
                    mnemonicTitle: nls.localize(
                        { key: 'miGotoSymbolInWorkspace', comment: ['&& denotes a mnemonic'] },
                        'Go to Symbol in &&Workspace...'
                    )
                },
                f1: true,
                keybinding: { weight: KeybindingWeight.WorkbenchContrib, primary: KeyMod.CtrlCmd | KeyCode.KeyT },
                menu: { id: MenuId.MenubarGoMenu, group: '3_global_nav', order: 2 }
            });
        }

        override run(accessor: ServicesAccessor) {
            return asPromise(() => {
                accessor.get(IQuickInputService).quickAccess.show(ShowAllSymbolsAction.ALL_SYMBOLS_PREFIX);
            });
        }
    }
);

//#endregion

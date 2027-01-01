/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ReplaceAllAction } from '@/ui/features/search/searchWidget.js';
import { onUnexpectedError } from '@/vs/base/common/errors.js';
import { KeyCode, KeyMod } from '@/vs/base/common/keyCodes.js';
import { CONTEXT_FIND_WIDGET_NOT_VISIBLE } from '@/vs/editor/contrib/find/browser/findModel.js';
import { ContextKeyExpr } from '@/vs/platform/contextkey/common/contextkey.js';
import { KeybindingsRegistry, KeybindingWeight } from '@/vs/platform/keybinding/common/keybindingsRegistry.js';
import { getSearchView, isSearchViewFocused } from '@/vs/workbench/contrib/search/browser/searchActionsBase.js';
import * as Constants from '@/vs/workbench/contrib/search/common/constants.js';
import { IViewsService } from '@/vs/workbench/services/views/common/viewsService.js';

export function registerContributions() {
    KeybindingsRegistry.registerCommandAndKeybindingRule({
        id: ReplaceAllAction.ID,
        weight: KeybindingWeight.WorkbenchContrib,
        when: ContextKeyExpr.and(
            Constants.SearchContext.SearchViewVisibleKey,
            Constants.SearchContext.ReplaceActiveKey,
            CONTEXT_FIND_WIDGET_NOT_VISIBLE
        ),
        primary: KeyMod.Alt | KeyMod.CtrlCmd | KeyCode.Enter,
        handler: (accessor) => {
            const viewsService = accessor.get(IViewsService);
            if (isSearchViewFocused(viewsService)) {
                const searchView = getSearchView(viewsService);
                if (searchView) {
                    new ReplaceAllAction(searchView.searchAndReplaceWidget).run()?.catch(onUnexpectedError);
                }
            }
        }
    });
}

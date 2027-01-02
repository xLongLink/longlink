/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ReplaceAllAction } from '@/ui/features/search/searchWidget.js';
import { onUnexpectedError } from '@/base/common/errors.js';
import { KeyCode, KeyMod } from '@/base/common/keyCodes.js';
import { CONTEXT_FIND_WIDGET_NOT_VISIBLE } from '@/editor/contrib/find/browser/findModel.js';
import { ContextKeyExpr } from '@/platform/contextkey/common/contextkey.js';
import { KeybindingsRegistry, KeybindingWeight } from '@/platform/keybinding/common/keybindingsRegistry.js';
import { getSearchView, isSearchViewFocused } from '@/workbench/contrib/search/browser/searchActionsBase.js';
import * as Constants from '@/workbench/contrib/search/common/constants.js';
import { IViewsService } from '@/workbench/services/views/common/viewsService.js';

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

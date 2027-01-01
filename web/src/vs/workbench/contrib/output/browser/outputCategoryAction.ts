/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { viewFilterSubmenu } from '@/vs/workbench/browser/parts/views/viewMenuActions.js';
import { asPromise } from '@/vs/base/common/async.js';
import { escapeRegExpCharacters } from '@/vs/base/common/strings.js';
import { Action2, registerAction2 } from '@/vs/platform/actions/common/actions.js';
import { ContextKeyExpr } from '@/vs/platform/contextkey/common/contextkey.js';
import {
    HIDE_CATEGORY_FILTER_CONTEXT,
    IOutputService,
    OUTPUT_VIEW_ID
} from '@/vs/workbench/services/output/common/output.js';

export function registerOutputCategoryAction(
    outputService: IOutputService,
    categoryFilter: string,
    categoryName: string
) {
    return registerAction2(
        class extends Action2 {
            constructor() {
                super({
                    id: `workbench.actions.${OUTPUT_VIEW_ID}.toggle.${categoryFilter}`,
                    title: categoryName,
                    toggled: ContextKeyExpr.regex(
                        HIDE_CATEGORY_FILTER_CONTEXT.key,
                        new RegExp(`.*,${escapeRegExpCharacters(categoryFilter)},.*`)
                    ).negate(),
                    menu: {
                        id: viewFilterSubmenu,
                        group: '1_category_filter',
                        when: ContextKeyExpr.and(ContextKeyExpr.equals('view', OUTPUT_VIEW_ID))
                    }
                });
            }
            run(): Promise<void> {
                return asPromise(() => outputService.filters.toggleCategory(categoryFilter));
            }
        }
    );
}

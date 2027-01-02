/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@/base/common/codicons.js';
import { DisposableStore } from '@/base/common/lifecycle.js';
import { localize } from '@/nls.js';
import { Action2, MenuId, registerAction2 } from '@/platform/actions/common/actions.js';
import { ContextKeyExpr, RawContextKey } from '@/platform/contextkey/common/contextkey.js';

export function registerTreeViewActions(
    id: string,
    refreshContextKey: RawContextKey<boolean> | undefined,
    collapseAllContextKey: RawContextKey<boolean> | undefined,
    collapseAllToggleContextKey: RawContextKey<boolean> | undefined,
    refresh: () => Promise<void>,
    collapseAll: () => Promise<void>
) {
    const actions = new DisposableStore();
    actions.add(
        registerAction2(
            class extends Action2 {
                constructor() {
                    super({
                        id: `workbench.actions.treeView.${id}.refresh`,
                        title: localize('refresh', 'Refresh'),
                        menu: {
                            id: MenuId.ViewTitle,
                            when: ContextKeyExpr.and(ContextKeyExpr.equals('view', id), refreshContextKey),
                            group: 'navigation',
                            order: Number.MAX_SAFE_INTEGER - 1
                        },
                        icon: Codicon.refresh
                    });
                }
                async run(): Promise<void> {
                    return refresh();
                }
            }
        )
    );
    actions.add(
        registerAction2(
            class extends Action2 {
                constructor() {
                    super({
                        id: `workbench.actions.treeView.${id}.collapseAll`,
                        title: localize('collapseAll', 'Collapse All'),
                        menu: {
                            id: MenuId.ViewTitle,
                            when: ContextKeyExpr.and(ContextKeyExpr.equals('view', id), collapseAllContextKey),
                            group: 'navigation',
                            order: Number.MAX_SAFE_INTEGER
                        },
                        precondition: collapseAllToggleContextKey,
                        icon: Codicon.collapseAll
                    });
                }
                async run(): Promise<void> {
                    return collapseAll();
                }
            }
        )
    );
    return actions;
}

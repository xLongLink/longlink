/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SCMHistoryViewPane } from '@/ui/features/scm/scmHistoryViewPane.js';
import { ViewAction } from '@/ui/workbench/parts/views/viewPane.js';
import { Codicon } from '@/vs/base/common/codicons.js';
import { onUnexpectedError } from '@/vs/base/common/errors.js';
import { DisposableStore } from '@/vs/base/common/lifecycle.js';
import { basename } from '@/vs/base/common/path.js';
import { localize } from '@/vs/nls.js';
import { Action2, IMenuService, isIMenuItem, MenuId, MenuRegistry, registerAction2 } from '@/vs/platform/actions/common/actions.js';
import { ICommandService } from '@/vs/platform/commands/common/commands.js';
import { ContextKeyExpr, IContextKeyService } from '@/vs/platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '@/vs/platform/instantiation/common/instantiation.js';
import { ScmHistoryItemResolver } from '@/vs/workbench/contrib/multiDiffEditor/browser/scmMultiDiffSourceResolver.js';
import { ContextKeys } from '@/vs/workbench/contrib/scm/browser/scmViewActions.js';
import { getHistoryItemEditorTitle } from '@/vs/workbench/contrib/scm/browser/util.js';
import {
    ISCMHistoryItem,
    ISCMHistoryItemChange,
    ISCMHistoryItemRef,
    SCMIncomingHistoryItemId,
    SCMOutgoingHistoryItemId
} from '@/vs/workbench/contrib/scm/common/history.js';
import { HISTORY_VIEW_PANE_ID, ISCMProvider, ViewMode } from '@/vs/workbench/contrib/scm/common/scm.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';

export const PICK_REPOSITORY_ACTION_ID = 'workbench.scm.action.graph.pickRepository';
export const PICK_HISTORY_ITEM_REFS_ACTION_ID = 'workbench.scm.action.graph.pickHistoryItemRefs';

registerAction2(
    class extends ViewAction<SCMHistoryViewPane> {
        constructor() {
            super({
                id: PICK_REPOSITORY_ACTION_ID,
                title: localize('repositoryPicker', 'Repository Picker'),
                viewId: HISTORY_VIEW_PANE_ID,
                f1: false,
                menu: {
                    id: MenuId.SCMHistoryTitle,
                    when: ContextKeyExpr.and(
                        ContextKeyExpr.has('scm.providerCount'),
                        ContextKeyExpr.greater('scm.providerCount', 1),
                        ContextKeyExpr.equals('config.scm.repositories.selectionMode', 'multiple')
                    ),
                    group: 'navigation',
                    order: 0
                }
            });
        }

        runInView(_: ServicesAccessor, view: SCMHistoryViewPane): Promise<void> {
            view.pickRepository()?.catch(onUnexpectedError);
            return Promise.resolve();
        }
    }
);

registerAction2(
    class extends ViewAction<SCMHistoryViewPane> {
        constructor() {
            super({
                id: PICK_HISTORY_ITEM_REFS_ACTION_ID,
                title: localize('referencePicker', 'History Item Reference Picker'),
                icon: Codicon.gitBranch,
                viewId: HISTORY_VIEW_PANE_ID,
                precondition: ContextKeys.SCMHistoryItemCount.notEqualsTo(0),
                f1: false,
                menu: { id: MenuId.SCMHistoryTitle, group: 'navigation', order: 1 }
            });
        }

        runInView(_: ServicesAccessor, view: SCMHistoryViewPane): Promise<void> {
            view.pickHistoryItemRef()?.catch(onUnexpectedError);
            return Promise.resolve();
        }
    }
);

registerAction2(
    class extends ViewAction<SCMHistoryViewPane> {
        constructor() {
            super({
                id: 'workbench.scm.action.graph.revealCurrentHistoryItem',
                title: localize('goToCurrentHistoryItem', 'Go to Current History Item'),
                icon: Codicon.target,
                viewId: HISTORY_VIEW_PANE_ID,
                precondition: ContextKeyExpr.and(
                    ContextKeys.SCMHistoryItemCount.notEqualsTo(0),
                    ContextKeys.SCMCurrentHistoryItemRefInFilter.isEqualTo(true)
                ),
                f1: false,
                menu: { id: MenuId.SCMHistoryTitle, group: 'navigation', order: 2 }
            });
        }

        runInView(_: ServicesAccessor, view: SCMHistoryViewPane): Promise<void> {
            view.revealCurrentHistoryItem()?.catch(onUnexpectedError);
            return Promise.resolve();
        }
    }
);

registerAction2(
    class extends ViewAction<SCMHistoryViewPane> {
        constructor() {
            super({
                id: 'workbench.scm.action.graph.refresh',
                title: localize('refreshGraph', 'Refresh'),
                viewId: HISTORY_VIEW_PANE_ID,
                f1: false,
                icon: Codicon.refresh,
                menu: { id: MenuId.SCMHistoryTitle, group: 'navigation', order: 1000 }
            });
        }

        runInView(_: ServicesAccessor, view: SCMHistoryViewPane): Promise<void> {
            view.refresh()?.catch(onUnexpectedError);
            return Promise.resolve();
        }
    }
);

registerAction2(
    class extends ViewAction<SCMHistoryViewPane> {
        constructor() {
            super({
                id: 'workbench.scm.action.graph.setListViewMode',
                title: localize('setListViewMode', 'View as List'),
                viewId: HISTORY_VIEW_PANE_ID,
                toggled: ContextKeys.SCMHistoryViewMode.isEqualTo(ViewMode.List),
                menu: { id: MenuId.SCMHistoryTitle, group: '9_viewmode', order: 1 },
                f1: false
            });
        }

        runInView(_: ServicesAccessor, view: SCMHistoryViewPane): Promise<void> {
            view.setViewMode(ViewMode.List);
            return Promise.resolve();
        }
    }
);

registerAction2(
    class extends ViewAction<SCMHistoryViewPane> {
        constructor() {
            super({
                id: 'workbench.scm.action.graph.setTreeViewMode',
                title: localize('setTreeViewMode', 'View as Tree'),
                viewId: HISTORY_VIEW_PANE_ID,
                toggled: ContextKeys.SCMHistoryViewMode.isEqualTo(ViewMode.Tree),
                menu: { id: MenuId.SCMHistoryTitle, group: '9_viewmode', order: 2 },
                f1: false
            });
        }

        runInView(_: ServicesAccessor, view: SCMHistoryViewPane): Promise<void> {
            view.setViewMode(ViewMode.Tree);
            return Promise.resolve();
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'workbench.scm.action.graph.viewChanges',
                title: localize('openChanges', 'Open Changes'),
                icon: Codicon.diffMultiple,
                f1: false,
                menu: [
                    { id: MenuId.SCMHistoryItemContext, group: 'inline', order: 1 },
                    { id: MenuId.SCMHistoryItemContext, group: '0_view', order: 1 }
                ]
            });
        }

        override async run(accessor: ServicesAccessor, provider: ISCMProvider, ...historyItems: ISCMHistoryItem[]) {
            const commandService = accessor.get(ICommandService);
            const historyProvider = provider.historyProvider.get();
            const historyItemRef = historyProvider?.historyItemRef.get();
            const historyItemRemoteRef = historyProvider?.historyItemRemoteRef.get();

            if (!provider || !historyProvider || !historyItemRef || historyItems.length === 0) {
                return;
            }

            const historyItem = historyItems[0];
            let title: string | undefined;
            let historyItemId: string | undefined;
            let historyItemParentId: string | undefined;

            if (
                historyItemRemoteRef &&
                (historyItem.id === SCMIncomingHistoryItemId || historyItem.id === SCMOutgoingHistoryItemId)
            ) {
                // Incoming/Outgoing changes history item
                const mergeBase = await historyProvider.resolveHistoryItemRefsCommonAncestor([
                    historyItemRef.name,
                    historyItemRemoteRef.name
                ]);

                if (mergeBase && historyItem.id === SCMIncomingHistoryItemId) {
                    // Incoming changes history item
                    title = `${historyItem.subject} - ${historyItemRef.name} \u2194 ${historyItemRemoteRef.name}`;
                    historyItemId = historyItemRemoteRef.id;
                    historyItemParentId = mergeBase;
                } else if (mergeBase && historyItem.id === SCMOutgoingHistoryItemId) {
                    // Outgoing changes history item
                    title = `${historyItem.subject} - ${historyItemRemoteRef.name} \u2194 ${historyItemRef.name}`;
                    historyItemId = historyItemRef.id;
                    historyItemParentId = mergeBase;
                }
            } else {
                title = getHistoryItemEditorTitle(historyItem);
                historyItemId = historyItem.id;

                if (historyItem.parentIds.length > 0) {
                    // History item right above the incoming changes history item
                    if (historyItem.parentIds[0] === SCMIncomingHistoryItemId && historyItemRemoteRef) {
                        historyItemParentId = await historyProvider.resolveHistoryItemRefsCommonAncestor([
                            historyItemRef.name,
                            historyItemRemoteRef.name
                        ]);
                    } else {
                        historyItemParentId = historyItem.parentIds[0];
                    }
                }
            }

            if (!title || !historyItemId || !historyItemParentId) {
                return;
            }

            const multiDiffSourceUri = ScmHistoryItemResolver.getMultiDiffSourceUri(
                provider,
                historyItemId,
                historyItemParentId,
                ''
            );
            await commandService.executeCommand('_workbench.openMultiDiffEditor', { title, multiDiffSourceUri });
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'workbench.scm.action.graph.openFile',
                title: localize('openFile', 'Open File'),
                icon: Codicon.goToFile,
                f1: false,
                menu: [
                    { id: MenuId.SCMHistoryItemChangeContext, group: 'inline', order: 1 },
                    { id: MenuId.SCMHistoryItemChangeContext, group: '0_view', order: 1 }
                ]
            });
        }

        override async run(
            accessor: ServicesAccessor,
            historyItem: ISCMHistoryItem,
            historyItemChange: ISCMHistoryItemChange
        ) {
            const editorService = accessor.get(IEditorService);

            if (!historyItem || !historyItemChange.modifiedUri) {
                return;
            }

            let version: string;
            if (historyItem.id === SCMIncomingHistoryItemId) {
                version = localize('incomingChanges', 'Incoming Changes');
            } else if (historyItem.id === SCMOutgoingHistoryItemId) {
                version = localize('outgoingChanges', 'Outgoing Changes');
            } else {
                version = historyItem.displayId ?? historyItem.id;
            }

            const name = basename(historyItemChange.modifiedUri.fsPath);
            await editorService.openEditor({ resource: historyItemChange.modifiedUri, label: `${name} (${version})` });
        }
    }
);

export function registerHistoryItemRefActions(
    store: DisposableStore,
    menuService: IMenuService,
    context: IContextKeyService,
    references: readonly ISCMHistoryItemRef[] | undefined
) {
    if (!references?.length) return;
    const items = MenuRegistry.getMenuItems(MenuId.SCMHistoryItemRefContext).filter(isIMenuItem);
    if (!items.length) return;

    const refsByAction = new Map<string, ISCMHistoryItemRef[]>();
    for (const ref of references) {
        const overlay = context.createOverlay([['scmHistoryItemRef', ref.id]]);
        for (const [, actions] of menuService.getMenuActions(MenuId.SCMHistoryItemRefContext, overlay)) {
            for (const action of actions) {
                const refs = refsByAction.get(action.id);
                if (refs) refs.push(ref);
                else refsByAction.set(action.id, [ref]);
            }
        }
    }

    for (const { command, group, order } of items) {
        const refs = refsByAction.get(command.id);
        if (!refs) continue;
        store.add(MenuRegistry.appendMenuItem(MenuId.SCMHistoryItemContext, {
            title: command.title, submenu: MenuId.for(command.id), group, order
        }));
        for (const ref of refs) store.add(registerHistoryItemRefAction(command.id, ref));
    }
}

function registerHistoryItemRefAction(actionId: string, historyItemRef: ISCMHistoryItemRef) {
    return registerAction2(
        class extends Action2 {
            constructor() {
                super({
                    id: `${actionId}.${historyItemRef.id}`,
                    title: historyItemRef.name,
                    menu: { id: MenuId.for(actionId), group: historyItemRef.category }
                });
            }
            override run(accessor: ServicesAccessor, ...args: unknown[]): void {
                const commandService = accessor.get(ICommandService);
                commandService.executeCommand(actionId, ...args, historyItemRef.id)?.catch(onUnexpectedError);
            }
        }
    );
}

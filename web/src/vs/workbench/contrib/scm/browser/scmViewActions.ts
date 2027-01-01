/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SCMViewPane } from '@/ui/features/scm/scmViewPane.js';
import { ViewAction } from '@/ui/workbench/parts/views/viewPane.js';
import { Codicon } from '@/vs/base/common/codicons.js';
import { Iterable } from '@/vs/base/common/iterator.js';
import { DisposableStore, dispose } from '@/vs/base/common/lifecycle.js';
import { localize } from '@/vs/nls.js';
import {
    Action2,
    IAction2Options,
    MenuId,
    MenuRegistry,
    registerAction2
} from '@/vs/platform/actions/common/actions.js';
import {
    ContextKeyExpr,
    IContextKey,
    IContextKeyService,
    RawContextKey
} from '@/vs/platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '@/vs/platform/instantiation/common/instantiation.js';
import { ITelemetryService } from '@/vs/platform/telemetry/common/telemetry.js';
import { RepositoryContextKeys } from '@/vs/workbench/contrib/scm/browser/scmViewService.js';
import {
    ISCMRepository,
    ISCMRepositorySelectionMode,
    ISCMRepositorySortKey,
    ISCMResourceGroup,
    ISCMService,
    ISCMViewService,
    VIEW_PANE_ID,
    ViewMode
} from '@/vs/workbench/contrib/scm/common/scm.js';

export const enum ViewSortKey {
    Path = 'path',
    Name = 'name',
    Status = 'status'
}

export const Menus = {
    ViewSort: new MenuId('SCMViewSort'),
    Repositories: new MenuId('SCMRepositories'),
    ChangesSettings: new MenuId('SCMChangesSettings')
};

export const ContextKeys = {
    SCMViewMode: new RawContextKey<ViewMode>('scmViewMode', ViewMode.List),
    SCMViewSortKey: new RawContextKey<ViewSortKey>('scmViewSortKey', ViewSortKey.Path),
    SCMViewShowStructuralDiff: new RawContextKey<boolean>('scmViewShowStructuralDiff', false),
    SCMViewHasStructuralDiffProvider: new RawContextKey<boolean>('scmViewHasStructuralDiffProvider', false),
    SCMViewAreAllRepositoriesCollapsed: new RawContextKey<boolean>('scmViewAreAllRepositoriesCollapsed', false),
    SCMViewIsAnyRepositoryCollapsible: new RawContextKey<boolean>('scmViewIsAnyRepositoryCollapsible', false),
    SCMProvider: new RawContextKey<string | undefined>('scmProvider', undefined),
    SCMProviderRootUri: new RawContextKey<string | undefined>('scmProviderRootUri', undefined),
    SCMProviderHasRootUri: new RawContextKey<boolean>('scmProviderHasRootUri', undefined),
    SCMHistoryItemCount: new RawContextKey<number>('scmHistoryItemCount', 0),
    SCMHistoryViewMode: new RawContextKey<ViewMode>('scmHistoryViewMode', ViewMode.List),
    SCMCurrentHistoryItemRefHasRemote: new RawContextKey<boolean>('scmCurrentHistoryItemRefHasRemote', false),
    SCMCurrentHistoryItemRefHasBase: new RawContextKey<boolean>('scmCurrentHistoryItemRefHasBase', false),
    SCMCurrentHistoryItemRefInFilter: new RawContextKey<boolean>('scmCurrentHistoryItemRefInFilter', false),
    RepositoryCount: new RawContextKey<number>('scmRepositoryCount', 0),
    RepositoryVisibilityCount: new RawContextKey<number>('scmRepositoryVisibleCount', 0),
    RepositoryVisibility(repository: ISCMRepository) {
        // Omit global metadata and let reset remove the repository-specific key.
        return new RawContextKey<boolean>(`scmRepositoryVisible:${repository.provider.id}`, undefined, true);
    }
};

MenuRegistry.appendMenuItem(MenuId.SCMTitle, {
    title: localize('sortAction', 'View & Sort'),
    submenu: Menus.ViewSort,
    when: ContextKeyExpr.and(ContextKeyExpr.equals('view', VIEW_PANE_ID), ContextKeys.RepositoryCount.notEqualsTo(0)),
    group: '0_view&sort',
    order: 1
});

MenuRegistry.appendMenuItem(Menus.ViewSort, {
    title: localize('repositories', 'Repositories'),
    submenu: Menus.Repositories,
    when: ContextKeyExpr.greater(ContextKeys.RepositoryCount.key, 1),
    group: '0_repositories'
});

class RepositoryVisibilityAction extends Action2 {
    private repository: ISCMRepository;

    constructor(repository: ISCMRepository) {
        super({
            id: `workbench.scm.action.toggleRepositoryVisibility.${repository.provider.id}`,
            title: repository.provider.name,
            f1: false,
            precondition: ContextKeyExpr.or(
                ContextKeys.RepositoryVisibilityCount.notEqualsTo(1),
                ContextKeys.RepositoryVisibility(repository).isEqualTo(false)
            ),
            toggled: ContextKeys.RepositoryVisibility(repository).isEqualTo(true),
            menu: { id: Menus.Repositories, group: '0_repositories' }
        });
        this.repository = repository;
    }

    run(accessor: ServicesAccessor) {
        const scmViewService = accessor.get(ISCMViewService);
        scmViewService.toggleVisibility(this.repository);
    }
}

interface RepositoryVisibilityItem {
    readonly contextKey: IContextKey<boolean>;
    dispose(): void;
}

export class RepositoryVisibilityActionController {
    private items = new Map<ISCMRepository, RepositoryVisibilityItem>();
    private repositoryCountContextKey: IContextKey<number>;
    private repositoryVisibilityCountContextKey: IContextKey<number>;
    private readonly disposables = new DisposableStore();

    constructor(
        @IContextKeyService private contextKeyService: IContextKeyService,
        @ISCMViewService private readonly scmViewService: ISCMViewService,
        @ISCMService scmService: ISCMService
    ) {
        this.repositoryCountContextKey = ContextKeys.RepositoryCount.bindTo(contextKeyService);
        this.repositoryVisibilityCountContextKey = ContextKeys.RepositoryVisibilityCount.bindTo(contextKeyService);

        scmViewService.onDidChangeVisibleRepositories(
            this.onDidChangeVisibleRepositories.bind(this),
            undefined,
            this.disposables
        );
        scmService.onDidAddRepository(this.onDidAddRepository.bind(this), undefined, this.disposables);
        scmService.onDidRemoveRepository(this.onDidRemoveRepository.bind(this), undefined, this.disposables);

        for (const repository of scmService.repositories) {
            this.onDidAddRepository(repository);
        }
    }

    private onDidAddRepository(repository: ISCMRepository): void {
        const action = registerAction2(
            class extends RepositoryVisibilityAction {
                constructor() {
                    super(repository);
                }
            }
        );

        const contextKey = ContextKeys.RepositoryVisibility(repository).bindTo(this.contextKeyService);
        contextKey.set(this.scmViewService.isVisible(repository));

        this.items.set(repository, {
            contextKey,
            dispose() {
                contextKey.reset();
                action.dispose();
            }
        });

        this.updateRepositoryContextKeys();
    }

    private onDidRemoveRepository(repository: ISCMRepository): void {
        this.items.get(repository)?.dispose();
        this.items.delete(repository);
        this.updateRepositoryContextKeys();
    }

    private onDidChangeVisibleRepositories(): void {
        let count = 0;

        for (const [repository, item] of this.items) {
            const isVisible = this.scmViewService.isVisible(repository);
            item.contextKey.set(isVisible);

            if (isVisible) {
                count++;
            }
        }

        this.repositoryCountContextKey.set(this.items.size);
        this.repositoryVisibilityCountContextKey.set(count);
    }

    private updateRepositoryContextKeys(): void {
        this.repositoryCountContextKey.set(this.items.size);
        this.repositoryVisibilityCountContextKey.set(
            Iterable.reduce(
                this.items.keys(),
                (r, repository) => r + (this.scmViewService.isVisible(repository) ? 1 : 0),
                0
            )
        );
    }

    dispose(): void {
        this.disposables.dispose();
        dispose(this.items.values());
        this.items.clear();
    }
}

class SetListViewModeAction extends ViewAction<SCMViewPane> {
    constructor(id = 'workbench.scm.action.setListViewMode', menu: Partial<IAction2Options['menu']> = {}) {
        super({
            id,
            title: localize('setListViewMode', 'View as List'),
            viewId: VIEW_PANE_ID,
            f1: false,
            icon: Codicon.listTree,
            toggled: ContextKeys.SCMViewMode.isEqualTo(ViewMode.List),
            menu: { id: Menus.ViewSort, group: '1_viewmode', ...menu }
        });
    }

    runInView(_: ServicesAccessor, view: SCMViewPane): Promise<void> {
        view.viewMode = ViewMode.List;
        return Promise.resolve();
    }
}

class SetListViewModeNavigationAction extends SetListViewModeAction {
    constructor() {
        super('workbench.scm.action.setListViewModeNavigation', {
            id: MenuId.SCMTitle,
            when: ContextKeyExpr.and(
                ContextKeyExpr.equals('view', VIEW_PANE_ID),
                ContextKeys.RepositoryCount.notEqualsTo(0),
                ContextKeys.SCMViewMode.isEqualTo(ViewMode.Tree)
            ),
            group: 'navigation',
            isHiddenByDefault: true,
            order: -1000
        });
    }
}

class SetTreeViewModeAction extends ViewAction<SCMViewPane> {
    constructor(id = 'workbench.scm.action.setTreeViewMode', menu: Partial<IAction2Options['menu']> = {}) {
        super({
            id,
            title: localize('setTreeViewMode', 'View as Tree'),
            viewId: VIEW_PANE_ID,
            f1: false,
            icon: Codicon.listFlat,
            toggled: ContextKeys.SCMViewMode.isEqualTo(ViewMode.Tree),
            menu: { id: Menus.ViewSort, group: '1_viewmode', ...menu }
        });
    }

    runInView(_: ServicesAccessor, view: SCMViewPane): Promise<void> {
        view.viewMode = ViewMode.Tree;
        return Promise.resolve();
    }
}

class SetTreeViewModeNavigationAction extends SetTreeViewModeAction {
    constructor() {
        super('workbench.scm.action.setTreeViewModeNavigation', {
            id: MenuId.SCMTitle,
            when: ContextKeyExpr.and(
                ContextKeyExpr.equals('view', VIEW_PANE_ID),
                ContextKeys.RepositoryCount.notEqualsTo(0),
                ContextKeys.SCMViewMode.isEqualTo(ViewMode.List)
            ),
            group: 'navigation',
            isHiddenByDefault: true,
            order: -1000
        });
    }
}

registerAction2(SetListViewModeAction);
registerAction2(SetTreeViewModeAction);
registerAction2(SetListViewModeNavigationAction);
registerAction2(SetTreeViewModeNavigationAction);

abstract class RepositorySortAction extends Action2 {
    constructor(
        private sortKey: ISCMRepositorySortKey,
        title: string
    ) {
        super({
            id: `workbench.scm.action.repositories.setSortKey.${sortKey}`,
            title,
            f1: false,
            toggled: RepositoryContextKeys.RepositorySortKey.isEqualTo(sortKey),
            menu: [
                { id: Menus.Repositories, group: '1_sort' },
                { id: MenuId.SCMSourceControlTitle, group: '1_sort' }
            ]
        });
    }

    run(accessor: ServicesAccessor) {
        accessor.get(ISCMViewService).toggleSortKey(this.sortKey);
    }
}

class RepositorySortByDiscoveryTimeAction extends RepositorySortAction {
    constructor() {
        super(ISCMRepositorySortKey.DiscoveryTime, localize('repositorySortByDiscoveryTime', 'Sort by Discovery Time'));
    }
}

class RepositorySortByNameAction extends RepositorySortAction {
    constructor() {
        super(ISCMRepositorySortKey.Name, localize('repositorySortByName', 'Sort by Name'));
    }
}

class RepositorySortByPathAction extends RepositorySortAction {
    constructor() {
        super(ISCMRepositorySortKey.Path, localize('repositorySortByPath', 'Sort by Path'));
    }
}

registerAction2(RepositorySortByDiscoveryTimeAction);
registerAction2(RepositorySortByNameAction);
registerAction2(RepositorySortByPathAction);

abstract class RepositorySelectionModeAction extends Action2 {
    constructor(
        private readonly selectionMode: ISCMRepositorySelectionMode,
        title: string,
        order: number
    ) {
        super({
            id: `workbench.scm.action.repositories.setSelectionMode.${selectionMode}`,
            title,
            f1: false,
            toggled: RepositoryContextKeys.RepositorySelectionMode.isEqualTo(selectionMode),
            menu: [
                {
                    id: Menus.Repositories,
                    when: ContextKeyExpr.and(
                        ContextKeyExpr.has('scm.providerCount'),
                        ContextKeyExpr.greater('scm.providerCount', 1)
                    ),
                    group: '2_selectionMode',
                    order
                },
                {
                    id: MenuId.SCMSourceControlTitle,
                    when: ContextKeyExpr.and(
                        ContextKeyExpr.has('scm.providerCount'),
                        ContextKeyExpr.greater('scm.providerCount', 1)
                    ),
                    group: '2_selectionMode',
                    order
                }
            ]
        });
    }

    override run(accessor: ServicesAccessor): void {
        accessor.get(ISCMViewService).toggleSelectionMode(this.selectionMode);
    }
}

class RepositorySingleSelectionModeAction extends RepositorySelectionModeAction {
    constructor() {
        super(
            ISCMRepositorySelectionMode.Single,
            localize('repositorySingleSelectionMode', 'Select Single Repository'),
            1
        );
    }
}

class RepositoryMultiSelectionModeAction extends RepositorySelectionModeAction {
    constructor() {
        super(
            ISCMRepositorySelectionMode.Multiple,
            localize('repositoryMultiSelectionMode', 'Select Multiple Repositories'),
            2
        );
    }
}

registerAction2(RepositorySingleSelectionModeAction);
registerAction2(RepositoryMultiSelectionModeAction);

abstract class SetSortKeyAction extends ViewAction<SCMViewPane> {
    constructor(
        private sortKey: ViewSortKey,
        title: string
    ) {
        super({
            id: `workbench.scm.action.setSortKey.${sortKey}`,
            title,
            viewId: VIEW_PANE_ID,
            f1: false,
            toggled: ContextKeys.SCMViewSortKey.isEqualTo(sortKey),
            precondition: ContextKeys.SCMViewMode.isEqualTo(ViewMode.List),
            menu: { id: Menus.ViewSort, group: '2_sort' }
        });
    }

    runInView(_: ServicesAccessor, view: SCMViewPane): Promise<void> {
        view.viewSortKey = this.sortKey;
        return Promise.resolve();
    }
}

class SetSortByNameAction extends SetSortKeyAction {
    constructor() {
        super(ViewSortKey.Name, localize('sortChangesByName', 'Sort Changes by Name'));
    }
}

class SetSortByPathAction extends SetSortKeyAction {
    constructor() {
        super(ViewSortKey.Path, localize('sortChangesByPath', 'Sort Changes by Path'));
    }
}

class SetSortByStatusAction extends SetSortKeyAction {
    constructor() {
        super(ViewSortKey.Status, localize('sortChangesByStatus', 'Sort Changes by Status'));
    }
}

registerAction2(SetSortByNameAction);
registerAction2(SetSortByPathAction);
registerAction2(SetSortByStatusAction);

type StructuralDiffToggledEvent = { enabled: 0 | 1 };

type StructuralDiffToggledClassification = {
    owner: 'dbaeumer';
    comment: 'Reports when the user shows or hides structural diffs in the Source Control view, to understand whether they are used.';
    enabled: {
        classification: 'SystemMetaData';
        purpose: 'FeatureInsight';
        isMeasurement: true;
        comment: '1 if structural diffs are shown after the toggle, otherwise 0.';
    };
};

class ToggleShowStructuralDiffAction extends ViewAction<SCMViewPane> {
    constructor() {
        super({
            id: 'workbench.scm.action.toggleShowStructuralDiff',
            title: localize('showStructuralDiff', 'Show Structural Diff'),
            viewId: VIEW_PANE_ID,
            f1: false,
            toggled: ContextKeys.SCMViewShowStructuralDiff,
            menu: {
                id: Menus.ViewSort,
                group: '3_structuralDiff',
                order: 1,
                when: ContextKeyExpr.and(
                    ContextKeyExpr.equals('config.scm.structuralDiff.enabled', true),
                    ContextKeys.SCMViewHasStructuralDiffProvider
                )
            }
        });
    }

    runInView(accessor: ServicesAccessor): void {
        const scmViewService = accessor.get(ISCMViewService);
        const show = !scmViewService.showStructuralDiff.get();
        scmViewService.setShowStructuralDiff(show);
        // Reported here rather than in the service, which also updates when another window changes the choice.
        accessor
            .get(ITelemetryService)
            .publicLog2<StructuralDiffToggledEvent, StructuralDiffToggledClassification>('scmStructuralDiffToggled', {
                enabled: show ? 1 : 0
            });
    }
}

registerAction2(ToggleShowStructuralDiffAction);

class CollapseAllRepositoriesAction extends ViewAction<SCMViewPane> {
    constructor() {
        super({
            id: `workbench.scm.action.collapseAllRepositories`,
            title: localize('collapse all', 'Collapse All Repositories'),
            viewId: VIEW_PANE_ID,
            f1: false,
            icon: Codicon.collapseAll,
            menu: {
                id: MenuId.SCMTitle,
                group: 'navigation',
                when: ContextKeyExpr.and(
                    ContextKeyExpr.equals('view', VIEW_PANE_ID),
                    ContextKeys.SCMViewIsAnyRepositoryCollapsible.isEqualTo(true),
                    ContextKeys.SCMViewAreAllRepositoriesCollapsed.isEqualTo(false)
                )
            }
        });
    }

    runInView(_: ServicesAccessor, view: SCMViewPane): Promise<void> {
        view.collapseAllRepositories();
        return Promise.resolve();
    }
}

class ExpandAllRepositoriesAction extends ViewAction<SCMViewPane> {
    constructor() {
        super({
            id: `workbench.scm.action.expandAllRepositories`,
            title: localize('expand all', 'Expand All Repositories'),
            viewId: VIEW_PANE_ID,
            f1: false,
            icon: Codicon.expandAll,
            menu: {
                id: MenuId.SCMTitle,
                group: 'navigation',
                when: ContextKeyExpr.and(
                    ContextKeyExpr.equals('view', VIEW_PANE_ID),
                    ContextKeys.SCMViewIsAnyRepositoryCollapsible.isEqualTo(true),
                    ContextKeys.SCMViewAreAllRepositoriesCollapsed.isEqualTo(true)
                )
            }
        });
    }

    runInView(_: ServicesAccessor, view: SCMViewPane): Promise<void> {
        view.expandAllRepositories();
        return Promise.resolve();
    }
}

registerAction2(CollapseAllRepositoriesAction);
registerAction2(ExpandAllRepositoriesAction);

class CollapseAllAction extends ViewAction<SCMViewPane> {
    constructor() {
        super({
            id: `workbench.scm.action.collapseAll`,
            title: localize('scmCollapseAll', 'Collapse All'),
            viewId: VIEW_PANE_ID,
            f1: false,
            icon: Codicon.collapseAll,
            menu: {
                id: MenuId.SCMResourceGroupContext,
                group: '9_collapse',
                when: ContextKeys.SCMViewMode.isEqualTo(ViewMode.Tree)
            }
        });
    }

    runInView(_accessor: ServicesAccessor, view: SCMViewPane, context?: ISCMResourceGroup): Promise<void> {
        if (context) {
            view.collapseAllResources(context);
        }
        return Promise.resolve();
    }
}

registerAction2(CollapseAllAction);

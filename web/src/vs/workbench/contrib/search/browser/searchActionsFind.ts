import { asPromise } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { dirname } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import * as nls from '@vswork/core/nls.js';
import { Action2, MenuId, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { IListService, WorkbenchCompressibleAsyncDataTree } from '@vswork/platform/list/browser/listService.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { IsSessionsWindowContext } from '@/vs/workbench/common/contextkeys.js';
import { ViewContainerLocation } from '@/vs/workbench/common/views.js';
import { IEditorGroupsService } from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { IPaneCompositePartService } from '@/vs/workbench/services/panecomposite/browser/panecomposite.js';
import { resolveResourcesForSearchIncludes } from '@/vs/workbench/services/search/common/queryBuilder.js';
import { ISearchConfiguration, ISearchConfigurationProperties } from '@/vs/workbench/services/search/common/search.js';
import { IViewsService } from '@/vs/workbench/services/views/common/viewsService.js';
import { ExplorerViewPaneContainer } from '@/vs/workbench/contrib/files/browser/explorerViewlet.js';
import { getMultiSelectedResources, IExplorerService } from '@/vs/workbench/contrib/files/browser/files.js';
import {
    ExplorerFolderContext,
    ExplorerRootContext,
    FilesExplorerFocusCondition,
    VIEWLET_ID as VIEWLET_ID_FILES
} from '@/vs/workbench/contrib/files/common/files.js';
import * as SearchEditorConstants from '@/vs/workbench/contrib/searchEditor/browser/constants.js';
import * as Constants from '@/vs/workbench/contrib/search/common/constants.js';
import {
    category,
    findInFilesCommand,
    getElementsToOperateOn,
    getSearchView,
    IFindInFilesArgs,
    openSearchView
} from '@/vs/workbench/contrib/search/browser/searchActionsBase.js';
import { forcedExpandRecursively } from '@/vs/workbench/contrib/search/browser/searchActionsTopBar.js';
import {
    ISearchResult,
    ISearchTreeFileMatch,
    ISearchTreeFolderMatchWithResource,
    isSearchTreeFileMatch,
    isSearchTreeMatch,
    RenderableMatch
} from '@/vs/workbench/contrib/search/browser/searchTreeModel/searchTreeCommon.js';

registerAction2(
    class RestrictSearchToFolderAction extends Action2 {
        constructor() {
            super({
                id: Constants.SearchCommandIds.RestrictSearchToFolderId,
                title: nls.localize2('restrictResultsToFolder', 'Restrict Search to Folder'),
                category,
                keybinding: {
                    weight: KeybindingWeight.WorkbenchContrib,
                    when: ContextKeyExpr.and(
                        Constants.SearchContext.SearchViewVisibleKey,
                        Constants.SearchContext.ResourceFolderFocusKey
                    ),
                    primary: KeyMod.Shift | KeyMod.Alt | KeyCode.KeyF
                },
                menu: [
                    {
                        id: MenuId.SearchContext,
                        group: 'search',
                        order: 3,
                        when: ContextKeyExpr.and(Constants.SearchContext.ResourceFolderFocusKey)
                    }
                ]
            });
        }
        async run(accessor: ServicesAccessor, folderMatch?: ISearchTreeFolderMatchWithResource) {
            await searchWithFolderCommand(accessor, false, true, undefined, folderMatch);
        }
    }
);

registerAction2(
    class ExpandSelectedTreeCommandAction extends Action2 {
        constructor() {
            super({
                id: Constants.SearchCommandIds.ExpandRecursivelyCommandId,
                title: nls.localize('search.expandRecursively', 'Expand Recursively'),
                category,
                menu: [
                    {
                        id: MenuId.SearchContext,
                        when: ContextKeyExpr.and(
                            Constants.SearchContext.FolderFocusKey,
                            Constants.SearchContext.HasSearchResults
                        ),
                        group: 'search',
                        order: 4
                    }
                ]
            });
        }

        override async run(accessor: ServicesAccessor) {
            return expandSelectSubtree(accessor);
        }
    }
);

registerAction2(
    class ExcludeFolderFromSearchAction extends Action2 {
        constructor() {
            super({
                id: Constants.SearchCommandIds.ExcludeFolderFromSearchId,
                title: nls.localize2('excludeFolderFromSearch', 'Exclude Folder from Search'),
                category,
                menu: [
                    {
                        id: MenuId.SearchContext,
                        group: 'search',
                        order: 4,
                        when: Constants.SearchContext.ResourceFolderFocusKey
                    }
                ]
            });
        }
        async run(accessor: ServicesAccessor, folderMatch?: ISearchTreeFolderMatchWithResource) {
            await searchWithFolderCommand(accessor, false, false, undefined, folderMatch);
        }
    }
);

registerAction2(
    class ExcludeFileTypeFromSearchAction extends Action2 {
        constructor() {
            super({
                id: Constants.SearchCommandIds.ExcludeFileTypeFromSearchId,
                title: nls.localize2('excludeFileTypeFromSearch', 'Exclude File Type from Search'),
                category,
                menu: [
                    { id: MenuId.SearchContext, group: 'search', order: 5, when: Constants.SearchContext.FileFocusKey }
                ]
            });
        }
        run(accessor: ServicesAccessor, fileMatch?: ISearchTreeFileMatch) {
            return asPromise(() => modifySearchFileTypePattern(accessor, fileMatch, true));
        }
    }
);

registerAction2(
    class IncludeFileTypeInSearchAction extends Action2 {
        constructor() {
            super({
                id: Constants.SearchCommandIds.IncludeFileTypeInSearchId,
                title: nls.localize2('includeFileTypeInSearch', 'Include File Type from Search'),
                category,
                menu: [
                    { id: MenuId.SearchContext, group: 'search', order: 6, when: Constants.SearchContext.FileFocusKey }
                ]
            });
        }
        run(accessor: ServicesAccessor, fileMatch?: ISearchTreeFileMatch) {
            return asPromise(() => modifySearchFileTypePattern(accessor, fileMatch, false));
        }
    }
);

registerAction2(
    class RevealInSideBarForSearchResultsAction extends Action2 {
        constructor() {
            super({
                id: Constants.SearchCommandIds.RevealInSideBarForSearchResults,
                title: nls.localize2('revealInSideBar', 'Reveal in Explorer View'),
                category,
                menu: [
                    {
                        id: MenuId.SearchContext,
                        when: ContextKeyExpr.and(
                            Constants.SearchContext.FileFocusKey,
                            Constants.SearchContext.HasSearchResults
                        ),
                        group: 'search_3',
                        order: 1
                    }
                ]
            });
        }

        override async run(accessor: ServicesAccessor, args: unknown) {
            const paneCompositeService = accessor.get(IPaneCompositePartService);
            const explorerService = accessor.get(IExplorerService);
            const contextService = accessor.get(IWorkspaceContextService);

            const searchView = getSearchView(accessor.get(IViewsService));
            if (!searchView) {
                return;
            }

            if (!isSearchTreeFileMatch(args)) {
                return;
            }
            const fileMatch = args;

            await paneCompositeService
                .openPaneComposite(VIEWLET_ID_FILES, ViewContainerLocation.Sidebar, false)
                .then((viewlet) => {
                    if (!viewlet) {
                        return;
                    }

                    const explorerViewContainer = viewlet.getViewPaneContainer() as ExplorerViewPaneContainer;
                    const uri = fileMatch.resource;
                    if (uri && contextService.isInsideWorkspace(uri)) {
                        const explorerView = explorerViewContainer.getExplorerView();
                        explorerView.setExpanded(true);
                        explorerService.select(uri, true).then(() => explorerView.focus(), onUnexpectedError);
                    }
                });
        }
    }
);

// Find in Files by default is the same as View: Show Search, but can be configured to open a search editor instead with the `search.mode` binding
registerAction2(
    class FindInFilesAction extends Action2 {
        constructor() {
            super({
                id: Constants.SearchCommandIds.FindInFilesActionId,
                title: {
                    ...nls.localize2('findInFiles', 'Find in Files'),
                    mnemonicTitle: nls.localize(
                        { key: 'miFindInFiles', comment: ['&& denotes a mnemonic'] },
                        'Find &&in Files'
                    )
                },
                metadata: {
                    description: nls.localize('findInFiles.description', 'Open a workspace search'),
                    args: [
                        {
                            name: nls.localize('findInFiles.args', 'A set of options for the search'),
                            schema: {
                                type: 'object',
                                properties: {
                                    query: { type: 'string' },
                                    replace: { type: 'string' },
                                    preserveCase: { type: 'boolean' },
                                    triggerSearch: { type: 'boolean' },
                                    filesToInclude: { type: 'string' },
                                    filesToExclude: { type: 'string' },
                                    isRegex: { type: 'boolean' },
                                    isCaseSensitive: { type: 'boolean' },
                                    matchWholeWord: { type: 'boolean' },
                                    useExcludeSettingsAndIgnoreFiles: { type: 'boolean' },
                                    onlyOpenEditors: { type: 'boolean' },
                                    showIncludesExcludes: { type: 'boolean' }
                                }
                            }
                        }
                    ]
                },
                category,
                keybinding: {
                    weight: KeybindingWeight.WorkbenchContrib,
                    primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyF
                },
                menu: [
                    {
                        id: MenuId.MenubarEditMenu,
                        group: '4_find_global',
                        order: 1,
                        when: IsSessionsWindowContext.negate()
                    }
                ],
                f1: true,
                precondition: IsSessionsWindowContext.negate()
            });
        }

        override async run(accessor: ServicesAccessor, args: IFindInFilesArgs = {}) {
            await findInFilesCommand(accessor, args);
        }
    }
);

registerAction2(
    class FindInFolderAction extends Action2 {
        // from explorer
        constructor() {
            super({
                id: Constants.SearchCommandIds.FindInFolderId,
                title: nls.localize2('findInFolder', 'Find in Folder...'),
                category,
                keybinding: {
                    weight: KeybindingWeight.WorkbenchContrib,
                    when: ContextKeyExpr.and(FilesExplorerFocusCondition, ExplorerFolderContext),
                    primary: KeyMod.Shift | KeyMod.Alt | KeyCode.KeyF
                },
                menu: [{ id: MenuId.ExplorerContext, group: '4_search', order: 10, when: ExplorerFolderContext }]
            });
        }
        async run(accessor: ServicesAccessor, resource?: URI) {
            await searchWithFolderCommand(accessor, true, true, resource);
        }
    }
);

registerAction2(
    class FindInWorkspaceAction extends Action2 {
        // from explorer
        constructor() {
            super({
                id: Constants.SearchCommandIds.FindInWorkspaceId,
                title: nls.localize2('findInWorkspace', 'Find in Workspace...'),
                category,
                menu: [
                    {
                        id: MenuId.ExplorerContext,
                        group: '4_search',
                        order: 10,
                        when: ContextKeyExpr.and(ExplorerRootContext, ExplorerFolderContext.toNegated())
                    }
                ]
            });
        }
        async run(accessor: ServicesAccessor) {
            const searchConfig = accessor.get(IConfigurationService).getValue<ISearchConfiguration>().search;
            const mode = searchConfig?.mode;

            if (mode === 'view') {
                const searchView = await openSearchView(accessor.get(IViewsService), true);
                searchView?.searchInFolders();
            } else {
                await accessor
                    .get(ICommandService)
                    .executeCommand(SearchEditorConstants.OpenEditorCommandId, {
                        location: mode === 'newEditor' ? 'new' : 'reuse',
                        filesToInclude: ''
                    });
            }
        }
    }
);

//#region Helpers
async function expandSelectSubtree(accessor: ServicesAccessor) {
    const viewsService = accessor.get(IViewsService);
    const searchView = getSearchView(viewsService);
    if (searchView) {
        const viewer = searchView.getControl();
        const selected = viewer.getFocus()[0];
        await forcedExpandRecursively(viewer, selected);
    }
}

function extractSearchFilePattern(fileName: string): string {
    const parts = fileName.split('.');

    if (parts.length <= 1) {
        return fileName;
    }

    const extensionParts = parts.slice(1);
    return `*.${extensionParts.join('.')}`;
}

function mergeSearchPatternIfNotExists(currentPatterns: string, newPattern: string): string {
    if (!currentPatterns.trim()) {
        return newPattern;
    }

    const existingPatterns = currentPatterns
        .split(',')
        .map((pattern) => pattern.trim())
        .filter((pattern) => pattern.length > 0);

    if (existingPatterns.includes(newPattern)) {
        return currentPatterns;
    }

    return `${currentPatterns}, ${newPattern}`;
}

async function searchWithFolderCommand(
    accessor: ServicesAccessor,
    isFromExplorer: boolean,
    isIncludes: boolean,
    resource?: URI,
    folderMatch?: ISearchTreeFolderMatchWithResource
) {
    const fileService = accessor.get(IFileService);
    const viewsService = accessor.get(IViewsService);
    const contextService = accessor.get(IWorkspaceContextService);
    const commandService = accessor.get(ICommandService);
    const searchConfig = accessor.get(IConfigurationService).getValue<ISearchConfiguration>().search;
    const mode = searchConfig?.mode;

    let resources: URI[];

    if (isFromExplorer) {
        resources = getMultiSelectedResources(
            resource,
            accessor.get(IListService),
            accessor.get(IEditorService),
            accessor.get(IEditorGroupsService),
            accessor.get(IExplorerService)
        );
    } else {
        const searchView = getSearchView(viewsService);
        if (!searchView) {
            return;
        }
        resources = getMultiSelectedSearchResources(searchView.getControl(), folderMatch, searchConfig);
    }

    const resolvedResources = fileService.resolveAll(resources.map((resource) => ({ resource }))).then((results) => {
        const folders: URI[] = [];
        results.forEach((result) => {
            if (result.success && result.stat) {
                folders.push(result.stat.isDirectory ? result.stat.resource : dirname(result.stat.resource));
            }
        });
        return resolveResourcesForSearchIncludes(folders, contextService);
    });

    if (mode === 'view') {
        const searchView = await openSearchView(viewsService, true);
        if (resources && resources.length && searchView) {
            if (isIncludes) {
                searchView.searchInFolders(await resolvedResources);
            } else {
                searchView.searchOutsideOfFolders(await resolvedResources);
            }
        }
        return undefined;
    } else {
        if (isIncludes) {
            return commandService.executeCommand(SearchEditorConstants.OpenEditorCommandId, {
                filesToInclude: (await resolvedResources).join(', '),
                showIncludesExcludes: true,
                location: mode === 'newEditor' ? 'new' : 'reuse'
            });
        } else {
            return commandService.executeCommand(SearchEditorConstants.OpenEditorCommandId, {
                filesToExclude: (await resolvedResources).join(', '),
                showIncludesExcludes: true,
                location: mode === 'newEditor' ? 'new' : 'reuse'
            });
        }
    }
}

function getMultiSelectedSearchResources(
    viewer: WorkbenchCompressibleAsyncDataTree<ISearchResult, RenderableMatch, void>,
    currElement: RenderableMatch | undefined,
    sortConfig: ISearchConfigurationProperties | undefined
): URI[] {
    return getElementsToOperateOn(viewer, currElement, sortConfig)
        .map((renderableMatch) => (isSearchTreeMatch(renderableMatch) ? null : renderableMatch.resource))
        .filter((renderableMatch): renderableMatch is URI => renderableMatch !== null);
}

function modifySearchFileTypePattern(
    accessor: ServicesAccessor,
    fileMatch: ISearchTreeFileMatch | undefined,
    isExclude: boolean
) {
    const viewsService = accessor.get(IViewsService);
    const searchView = getSearchView(viewsService);

    if (!searchView || !fileMatch) {
        return;
    }

    const resource = fileMatch.resource;
    const fileName = resource.path.split('/').pop() || '';

    const newPattern = extractSearchFilePattern(fileName);
    const patternWidget = isExclude ? searchView.searchExcludePattern : searchView.searchIncludePattern;
    const currentPatterns = patternWidget.getValue();
    const updatedPatterns = mergeSearchPatternIfNotExists(currentPatterns, newPattern);

    if (updatedPatterns !== currentPatterns) {
        patternWidget.setValue(updatedPatterns);
        searchView.toggleQueryDetails(false, true);
        searchView.triggerQueryChange({ preserveFocus: false });
    }
}

//#endregion

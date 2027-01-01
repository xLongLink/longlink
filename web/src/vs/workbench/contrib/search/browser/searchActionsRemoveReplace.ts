/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ITreeNavigator } from '@vswork/ui/base/tree/tree.js';
import { equals } from '@vswork/core/common/arrays.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import * as nls from '@vswork/core/nls.js';
import { Action2, MenuId, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { IInstantiationService, ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import {
    getSelectionKeyboardEvent,
    WorkbenchCompressibleAsyncDataTree
} from '@vswork/platform/list/browser/listService.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';

import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { ISearchConfiguration, ISearchConfigurationProperties } from '@/vs/workbench/services/search/common/search.js';
import { IViewsService } from '@/vs/workbench/services/views/common/viewsService.js';
import * as Constants from '@/vs/workbench/contrib/search/common/constants.js';
import { AITextSearchHeadingImpl } from '@/vs/workbench/contrib/search/browser/AISearch/aiSearchModel.js';
import { MatchInNotebook } from '@/vs/workbench/contrib/search/browser/notebookSearch/notebookSearchModel.js';
import { IReplaceService } from '@/vs/workbench/contrib/search/browser/replace.js';
import { category, getElementsToOperateOn, getSearchView, shouldRefocus } from '@/vs/workbench/contrib/search/browser/searchActionsBase.js';
import { searchRemoveIcon, searchReplaceIcon } from '@/vs/workbench/contrib/search/browser/searchIcons.js';
import {
    arrayContainsElementOrParent,
    ISearchResult,
    isSearchResult,
    isSearchTreeFileMatch,
    isSearchTreeFolderMatch,
    isSearchTreeMatch,
    isTextSearchHeading,
    RenderableMatch
} from '@/vs/workbench/contrib/search/browser/searchTreeModel/searchTreeCommon.js';
import { SearchView } from '@/vs/workbench/contrib/search/browser/searchView.js';

//#region Interfaces
export interface ISearchActionContext {
    readonly viewer: WorkbenchCompressibleAsyncDataTree<ISearchResult, RenderableMatch>;
    readonly element: RenderableMatch;
}

export interface IFindInFilesArgs {
    query?: string;
    replace?: string;
    preserveCase?: boolean;
    triggerSearch?: boolean;
    filesToInclude?: string;
    filesToExclude?: string;
    isRegex?: boolean;
    isCaseSensitive?: boolean;
    matchWholeWord?: boolean;
    useExcludeSettingsAndIgnoreFiles?: boolean;
    onlyOpenEditors?: boolean;
}

//#endregion

//#region Actions
registerAction2(
    class RemoveAction extends Action2 {
        constructor() {
            super({
                id: Constants.SearchCommandIds.RemoveActionId,
                title: nls.localize2('RemoveAction.label', 'Dismiss'),
                category,
                icon: searchRemoveIcon,
                keybinding: {
                    weight: KeybindingWeight.WorkbenchContrib,
                    when: ContextKeyExpr.and(
                        Constants.SearchContext.SearchViewVisibleKey,
                        Constants.SearchContext.FileMatchOrMatchFocusKey
                    ),
                    primary: KeyCode.Delete,
                    mac: { primary: KeyMod.CtrlCmd | KeyCode.Backspace }
                },
                menu: [
                    { id: MenuId.SearchContext, group: 'search', order: 2 },
                    {
                        id: MenuId.SearchActionMenu,
                        group: 'inline',
                        when: ContextKeyExpr.or(
                            Constants.SearchContext.FileFocusKey,
                            Constants.SearchContext.MatchFocusKey,
                            Constants.SearchContext.FolderFocusKey
                        ),
                        order: 2
                    }
                ]
            });
        }

        async run(accessor: ServicesAccessor, context: ISearchActionContext | undefined): Promise<void> {
            const viewsService = accessor.get(IViewsService);
            const configurationService = accessor.get(IConfigurationService);
            const searchView = getSearchView(viewsService);

            if (!searchView) {
                return;
            }

            let element = context?.element;
            let viewer = context?.viewer;
            if (!viewer) {
                viewer = searchView.getControl();
            }
            if (!element) {
                element = viewer.getFocus()[0] ?? undefined;
            }

            const elementsToRemove = getElementsToOperateOn(
                viewer,
                element,
                configurationService.getValue<ISearchConfigurationProperties>('search')
            );
            let focusElement = viewer.getFocus()[0] ?? undefined;

            if (elementsToRemove.length === 0) {
                return;
            }

            if (!focusElement || isSearchResult(focusElement)) {
                focusElement = element;
            }

            let nextFocusElement;
            const shouldRefocusMatch = shouldRefocus(elementsToRemove, focusElement);
            if (focusElement && shouldRefocusMatch) {
                nextFocusElement = await getElementToFocusAfterRemoved(viewer, focusElement, elementsToRemove);
            }

            const searchResult = searchView.searchResult;

            if (searchResult) {
                searchResult.batchRemove(elementsToRemove);
            }

            await searchView.queueRefreshTree(); // wait for refreshTree to finish

            if (focusElement && shouldRefocusMatch) {
                if (!nextFocusElement) {
                    // Ignore error if there are no elements left
                    nextFocusElement = await getLastNodeFromSameType(viewer, focusElement).catch(() => {});
                }

                if (nextFocusElement && !arrayContainsElementOrParent(nextFocusElement, elementsToRemove)) {
                    viewer.reveal(nextFocusElement);
                    viewer.setFocus([nextFocusElement], getSelectionKeyboardEvent());
                    viewer.setSelection([nextFocusElement], getSelectionKeyboardEvent());
                }
            } else if (!equals(viewer.getFocus(), viewer.getSelection())) {
                viewer.setSelection(viewer.getFocus());
            }

            viewer.domFocus();
        }
    }
);

registerAction2(
    class ReplaceAction extends Action2 {
        constructor() {
            super({
                id: Constants.SearchCommandIds.ReplaceActionId,
                title: nls.localize2('match.replace.label', 'Replace'),
                category,
                keybinding: {
                    weight: KeybindingWeight.WorkbenchContrib,
                    when: ContextKeyExpr.and(
                        Constants.SearchContext.SearchViewVisibleKey,
                        Constants.SearchContext.ReplaceActiveKey,
                        Constants.SearchContext.MatchFocusKey,
                        Constants.SearchContext.IsEditableItemKey
                    ),
                    primary: KeyMod.Shift | KeyMod.CtrlCmd | KeyCode.Digit1
                },
                icon: searchReplaceIcon,
                menu: [
                    {
                        id: MenuId.SearchContext,
                        when: ContextKeyExpr.and(
                            Constants.SearchContext.ReplaceActiveKey,
                            Constants.SearchContext.MatchFocusKey,
                            Constants.SearchContext.IsEditableItemKey
                        ),
                        group: 'search',
                        order: 1
                    },
                    {
                        id: MenuId.SearchActionMenu,
                        when: ContextKeyExpr.and(
                            Constants.SearchContext.ReplaceActiveKey,
                            Constants.SearchContext.MatchFocusKey,
                            Constants.SearchContext.IsEditableItemKey
                        ),
                        group: 'inline',
                        order: 1
                    }
                ]
            });
        }

        override async run(accessor: ServicesAccessor, context: ISearchActionContext | undefined) {
            return performReplace(accessor, context);
        }
    }
);

registerAction2(
    class ReplaceAllAction extends Action2 {
        constructor() {
            super({
                id: Constants.SearchCommandIds.ReplaceAllInFileActionId,
                title: nls.localize2('file.replaceAll.label', 'Replace All'),
                category,
                keybinding: {
                    weight: KeybindingWeight.WorkbenchContrib,
                    when: ContextKeyExpr.and(
                        Constants.SearchContext.SearchViewVisibleKey,
                        Constants.SearchContext.ReplaceActiveKey,
                        Constants.SearchContext.FileFocusKey,
                        Constants.SearchContext.IsEditableItemKey
                    ),
                    primary: KeyMod.Shift | KeyMod.CtrlCmd | KeyCode.Digit1,
                    secondary: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Enter]
                },
                icon: searchReplaceIcon,
                menu: [
                    {
                        id: MenuId.SearchContext,
                        when: ContextKeyExpr.and(
                            Constants.SearchContext.ReplaceActiveKey,
                            Constants.SearchContext.FileFocusKey,
                            Constants.SearchContext.IsEditableItemKey
                        ),
                        group: 'search',
                        order: 1
                    },
                    {
                        id: MenuId.SearchActionMenu,
                        when: ContextKeyExpr.and(
                            Constants.SearchContext.ReplaceActiveKey,
                            Constants.SearchContext.FileFocusKey,
                            Constants.SearchContext.IsEditableItemKey
                        ),
                        group: 'inline',
                        order: 1
                    }
                ]
            });
        }

        override async run(accessor: ServicesAccessor, context: ISearchActionContext | undefined) {
            return performReplace(accessor, context);
        }
    }
);

registerAction2(
    class ReplaceAllInFolderAction extends Action2 {
        constructor() {
            super({
                id: Constants.SearchCommandIds.ReplaceAllInFolderActionId,
                title: nls.localize2('file.replaceAll.label', 'Replace All'),
                category,
                keybinding: {
                    weight: KeybindingWeight.WorkbenchContrib,
                    when: ContextKeyExpr.and(
                        Constants.SearchContext.SearchViewVisibleKey,
                        Constants.SearchContext.ReplaceActiveKey,
                        Constants.SearchContext.FolderFocusKey,
                        Constants.SearchContext.IsEditableItemKey
                    ),
                    primary: KeyMod.Shift | KeyMod.CtrlCmd | KeyCode.Digit1,
                    secondary: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Enter]
                },
                icon: searchReplaceIcon,
                menu: [
                    {
                        id: MenuId.SearchContext,
                        when: ContextKeyExpr.and(
                            Constants.SearchContext.ReplaceActiveKey,
                            Constants.SearchContext.FolderFocusKey,
                            Constants.SearchContext.IsEditableItemKey
                        ),
                        group: 'search',
                        order: 1
                    },
                    {
                        id: MenuId.SearchActionMenu,
                        when: ContextKeyExpr.and(
                            Constants.SearchContext.ReplaceActiveKey,
                            Constants.SearchContext.FolderFocusKey,
                            Constants.SearchContext.IsEditableItemKey
                        ),
                        group: 'inline',
                        order: 1
                    }
                ]
            });
        }

        override async run(accessor: ServicesAccessor, context: ISearchActionContext | undefined) {
            return performReplace(accessor, context);
        }
    }
);

//#endregion

//#region Helpers

async function performReplace(accessor: ServicesAccessor, context: ISearchActionContext | undefined) {
    const configurationService = accessor.get(IConfigurationService);
    const viewsService = accessor.get(IViewsService);
    const instantiationService = accessor.get(IInstantiationService);

    const viewlet: SearchView | undefined = getSearchView(viewsService);
    const viewer: WorkbenchCompressibleAsyncDataTree<ISearchResult, RenderableMatch> | undefined =
        context?.viewer ?? viewlet?.getControl();

    if (!viewer) {
        return;
    }
    const element: RenderableMatch | null = context?.element ?? viewer.getFocus()[0];

    // since multiple elements can be selected, we need to check the type of the FolderMatch/FileMatch/Match before we perform the replace.
    const elementsToReplace = getElementsToOperateOn(
        viewer,
        element ?? undefined,
        configurationService.getValue<ISearchConfigurationProperties>('search')
    );
    let focusElement = viewer.getFocus()[0];

    if (
        !focusElement ||
        (focusElement && !arrayContainsElementOrParent(focusElement, elementsToReplace)) ||
        isSearchResult(focusElement)
    ) {
        focusElement = element;
    }

    if (elementsToReplace.length === 0) {
        return;
    }
    let nextFocusElement: RenderableMatch | null | undefined;
    if (focusElement) {
        nextFocusElement = await getElementToFocusAfterRemoved(viewer, focusElement, elementsToReplace);
    }

    const searchResult = viewlet?.searchResult;

    if (searchResult) {
        await searchResult.batchReplace(elementsToReplace);
    }

    await viewlet?.queueRefreshTree(); // wait for refreshTree to finish

    if (focusElement) {
        if (!nextFocusElement) {
            nextFocusElement = await getLastNodeFromSameType(viewer, focusElement);
        }

        if (nextFocusElement) {
            viewer.reveal(nextFocusElement);
            viewer.setFocus([nextFocusElement], getSelectionKeyboardEvent());
            viewer.setSelection([nextFocusElement], getSelectionKeyboardEvent());

            if (isSearchTreeMatch(nextFocusElement)) {
                const useReplacePreview =
                    configurationService.getValue<ISearchConfiguration>().search?.useReplacePreview;
                if (
                    !useReplacePreview ||
                    instantiationService.invokeFunction((accessor) => hasToOpenFile(accessor, nextFocusElement!)) ||
                    nextFocusElement instanceof MatchInNotebook
                ) {
                    viewlet?.open(nextFocusElement, true)?.catch(onUnexpectedError);
                } else {
                    instantiationService
                        .invokeFunction((accessor) => accessor.get(IReplaceService))
                        .openReplacePreview(nextFocusElement, true)
                        ?.catch(onUnexpectedError);
                }
            } else if (isSearchTreeFileMatch(nextFocusElement)) {
                viewlet?.open(nextFocusElement, true)?.catch(onUnexpectedError);
            }
        }
    }

    viewer.domFocus();
}

function hasToOpenFile(accessor: ServicesAccessor, currBottomElem: RenderableMatch): boolean {
    if (!isSearchTreeMatch(currBottomElem)) {
        return false;
    }
    const activeEditor = accessor.get(IEditorService).activeEditor;
    const file = activeEditor?.resource;
    if (file) {
        return accessor.get(IUriIdentityService).extUri.isEqual(file, currBottomElem.parent().resource);
    }
    return false;
}

function compareLevels(elem1: RenderableMatch, elem2: RenderableMatch) {
    if (isSearchTreeMatch(elem1)) {
        if (isSearchTreeMatch(elem2)) {
            return 0;
        } else {
            return -1;
        }
    } else if (isSearchTreeFileMatch(elem1)) {
        if (isSearchTreeMatch(elem2)) {
            return 1;
        } else if (isSearchTreeFileMatch(elem2)) {
            return 0;
        } else {
            return -1;
        }
    } else if (isSearchTreeFolderMatch(elem1)) {
        if (isTextSearchHeading(elem2)) {
            return -1;
        } else if (isSearchTreeFolderMatch(elem2)) {
            return 0;
        } else {
            return 1;
        }
    } else {
        if (isTextSearchHeading(elem2)) {
            return 0;
        } else {
            return 1;
        }
    }
}

/**
 * Returns element to focus after removing the given element
 */
export async function getElementToFocusAfterRemoved(
    viewer: Pick<ISearchActionContext['viewer'], 'expand'> & {
        navigate(element: RenderableMatch): ITreeNavigator<RenderableMatch>;
    },
    element: RenderableMatch,
    elementsToRemove: RenderableMatch[]
): Promise<RenderableMatch | null | undefined> {
    const navigator = viewer.navigate(element);
    const folder = isSearchTreeFolderMatch(element);
    const sameType = folder
        ? isSearchTreeFolderMatch
        : isSearchTreeFileMatch(element)
          ? isSearchTreeFileMatch
          : isSearchTreeMatch;
    for (let next = navigator.next(); next; next = navigator.next()) {
        if (sameType(next) && !arrayContainsElementOrParent(next, elementsToRemove)) {
            return next;
        }
        if (!folder) {
            if (next instanceof AITextSearchHeadingImpl) {
                return next;
            }
            await viewer.expand(next);
        }
    }
    return navigator.current();
}

/***
 * Finds the last element in the tree with the same type as `element`
 */
export async function getLastNodeFromSameType(
    viewer: Pick<ISearchActionContext['viewer'], 'expand' | 'lastVisibleElement' | 'getParentElement'>,
    element: RenderableMatch
): Promise<RenderableMatch | undefined> {
    let lastElem: RenderableMatch | null = viewer.lastVisibleElement ?? null;

    while (lastElem) {
        const compareVal = compareLevels(element, lastElem);
        if (compareVal === -1) {
            const expanded = await viewer.expand(lastElem);
            if (!expanded) {
                return lastElem;
            }
            lastElem = viewer.lastVisibleElement;
        } else if (compareVal === 1) {
            const potentialLastElem = viewer.getParentElement(lastElem);
            if (isSearchResult(potentialLastElem)) {
                break;
            } else {
                lastElem = potentialLastElem;
            }
        } else {
            return lastElem;
        }
    }

    return undefined;
}

//#endregion

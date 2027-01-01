/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import * as platform from '@vswork/core/common/platform.js';
import { assertType } from '@vswork/core/common/types.js';
import * as nls from '@vswork/core/nls.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import {
    Extensions as ConfigurationExtensions,
    IConfigurationRegistry
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import {
    Extensions as QuickAccessExtensions,
    IQuickAccessRegistry
} from '@vswork/platform/quickinput/common/quickAccess.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { ViewPaneContainer } from '@/vs/workbench/browser/parts/views/viewPaneContainer.js';
import {
    Extensions as ViewExtensions,
    IViewContainersRegistry,
    IViewDescriptor,
    IViewsRegistry,
    ViewContainerLocation
} from '@/vs/workbench/common/views.js';
import { VIEW_ID, VIEWLET_ID, ViewMode } from '@/vs/workbench/services/search/common/search.js';
import * as Constants from '@/vs/workbench/contrib/search/common/constants.js';
import { getWorkspaceSymbols, IWorkspaceSymbol, searchConfigurationNode, WorkspaceSymbolProviderRegistry } from '@/vs/workbench/contrib/search/common/search.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { SymbolKind } from '@vswork/editor/common/languages.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { IBrowserWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/browser/environmentService.js';
import { searchViewIcon } from '@/vs/workbench/contrib/search/browser/searchIcons.js';
import { SearchViewModelWorkbenchService } from '@/vs/workbench/contrib/search/browser/searchTreeModel/searchModel.js';
import { ISearchViewModelWorkbenchService } from '@/vs/workbench/contrib/search/browser/searchTreeModel/searchViewModelWorkbenchService.js';
import { SearchView } from '@/vs/workbench/contrib/search/browser/searchView.js';
import { registerContributions as searchWidgetContributions } from '@/vs/workbench/contrib/search/browser/searchWidget.js';

import '@/vs/workbench/contrib/search/browser/searchActionsCopy.js';
import '@/vs/workbench/contrib/search/browser/searchActionsFind.js';
import '@/vs/workbench/contrib/search/browser/searchActionsNav.js';
import '@/vs/workbench/contrib/search/browser/searchActionsRemoveReplace.js';
import '@/vs/workbench/contrib/search/browser/searchActionsTopBar.js';
import '@/vs/workbench/contrib/search/browser/searchActionsTextQuickAccess.js';
import '@/vs/workbench/contrib/search/browser/searchQuickAccess.contribution.js';
import '@/vs/workbench/contrib/search/browser/search.common.contribution.js';
import { AccessibleViewRegistry } from '@vswork/platform/accessibility/browser/accessibleViewRegistry.js';

import { Extensions, IConfigurationMigrationRegistry } from '@/vs/workbench/common/configuration.js';
import { TEXT_SEARCH_QUICK_ACCESS_PREFIX, TextSearchQuickAccess } from '@/vs/workbench/contrib/search/browser/quickTextSearch/textSearchQuickAccess.js';
import { SearchAccessibilityHelp } from '@/vs/workbench/contrib/search/browser/searchAccessibilityHelp.js';

registerSingleton(ISearchViewModelWorkbenchService, SearchViewModelWorkbenchService, InstantiationType.Delayed);

class WorkspaceSymbols extends Disposable {
    constructor(@IBrowserWorkbenchEnvironmentService environment: IBrowserWorkbenchEnvironmentService) {
        super();
        const search = environment.options?.workspaceSymbols;
        if (!search) return;
        this._register(WorkspaceSymbolProviderRegistry.register({
            async provideWorkspaceSymbols(query, token) {
                if (token.isCancellationRequested) return [];
                const hits = await search(query, token);
                return token.isCancellationRequested ? [] : hits.map(({ name, uri, line, start, end }) => ({
                    name, kind: SymbolKind.Object,
                    location: { uri, range: new Range(line + 1, start + 1, line + 1, end + 1) }
                }));
            }
        }));
    }
}

registerWorkbenchContribution2('vswork.symbols', WorkspaceSymbols, WorkbenchPhase.AfterRestored);

searchWidgetContributions();

AccessibleViewRegistry.register(new SearchAccessibilityHelp());

const SEARCH_MODE_CONFIG = 'search.mode';

const viewContainer = Registry.as<IViewContainersRegistry>(ViewExtensions.ViewContainersRegistry).registerViewContainer(
    {
        id: VIEWLET_ID,
        title: nls.localize2('search', 'Search'),
        ctorDescriptor: new SyncDescriptor(ViewPaneContainer, [
            VIEWLET_ID,
            { mergeViewWithContainerWhenSingleView: true }
        ]),
        hideIfEmpty: true,
        icon: searchViewIcon,
        order: 1
    },
    ViewContainerLocation.Sidebar,
    { doNotRegisterOpenCommand: true }
);

const viewDescriptor: IViewDescriptor = {
    id: VIEW_ID,
    containerIcon: searchViewIcon,
    name: nls.localize2('search', 'Search'),
    ctorDescriptor: new SyncDescriptor(SearchView),
    canToggleVisibility: false,
    canMoveView: true,
    openCommandActionDescriptor: {
        id: viewContainer.id,
        mnemonicTitle: nls.localize({ key: 'miViewSearch', comment: ['&& denotes a mnemonic'] }, '&&Search'),
        keybindings: {
            primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyF,
            // Yes, this is weird. See #116188, #115556, #115511, and now #124146, for examples of what can go wrong here.
            when: ContextKeyExpr.regex('neverMatch', /doesNotMatch/)
        },
        order: 1
    }
};

// Register search default location to sidebar
Registry.as<IViewsRegistry>(ViewExtensions.ViewsRegistry).registerViews([viewDescriptor], viewContainer);

// Register Quick Access Handler
const quickAccessRegistry = Registry.as<IQuickAccessRegistry>(QuickAccessExtensions.Quickaccess);

quickAccessRegistry.registerQuickAccessProvider({
    ctor: TextSearchQuickAccess,
    prefix: TEXT_SEARCH_QUICK_ACCESS_PREFIX,
    contextKey: 'inTextSearchPicker',
    placeholder: nls.localize('textSearchPickerPlaceholder', 'Search for text in your workspace files.'),
    helpEntries: [
        {
            description: nls.localize('textSearchPickerHelp', 'Search for Text'),
            commandId: Constants.SearchCommandIds.QuickTextSearchActionId,
            commandCenterOrder: 25
        }
    ]
});

// Configuration
const configurationRegistry = Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration);
configurationRegistry.registerConfiguration({
    ...searchConfigurationNode,
    properties: {
        [SEARCH_MODE_CONFIG]: {
            type: 'string',
            enum: ['view', 'reuseEditor', 'newEditor'],
            default: 'view',
            markdownDescription: nls.localize(
                'search.mode',
                'Controls where new `Search: Find in Files` and `Find in Folder` operations occur: either in the Search view, or in a search editor.'
            ),
            enumDescriptions: [
                nls.localize('search.mode.view', 'Search in the Search view, either in the panel or side bars.'),
                nls.localize(
                    'search.mode.reuseEditor',
                    'Search in an existing search editor if present, otherwise in a new search editor.'
                ),
                nls.localize('search.mode.newEditor', 'Search in a new search editor.')
            ]
        },
        'search.quickOpen.includeSymbols': {
            type: 'boolean',
            description: nls.localize(
                'search.quickOpen.includeSymbols',
                'Whether to include results from a global symbol search in the file results for Quick Open.'
            ),
            default: false
        },
        'search.quickOpen.includeHistory': {
            type: 'boolean',
            description: nls.localize(
                'search.quickOpen.includeHistory',
                'Whether to include results from recently opened files in the file results for Quick Open.'
            ),
            default: true,
            agentsWindow: { default: false }
        },
        'search.quickOpen.history.filterSortOrder': {
            type: 'string',
            enum: ['default', 'recency'],
            default: 'default',
            enumDescriptions: [
                nls.localize(
                    'filterSortOrder.default',
                    'History entries are sorted by relevance based on the filter value used. More relevant entries appear first.'
                ),
                nls.localize(
                    'filterSortOrder.recency',
                    'History entries are sorted by recency. More recently opened entries appear first.'
                )
            ],
            description: nls.localize(
                'filterSortOrder',
                'Controls sorting order of editor history in quick open when filtering.'
            )
        },
        'search.globalFindClipboard': {
            type: 'boolean',
            default: false,
            description: nls.localize(
                'search.globalFindClipboard',
                'Controls whether the Search view should read or modify the shared find clipboard on macOS.'
            ),
            included: platform.isMacintosh
        },
        'search.collapseResults': {
            type: 'string',
            enum: ['auto', 'alwaysCollapse', 'alwaysExpand'],
            enumDescriptions: [
                nls.localize(
                    'search.collapseResults.auto',
                    'Files with less than 10 results are expanded. Others are collapsed.'
                ),
                '',
                ''
            ],
            default: 'alwaysExpand',
            description: nls.localize(
                'search.collapseAllResults',
                'Controls whether the search results will be collapsed or expanded.'
            )
        },
        'search.useReplacePreview': {
            type: 'boolean',
            default: true,
            description: nls.localize(
                'search.useReplacePreview',
                'Controls whether to open Replace Preview when selecting or replacing a match.'
            )
        },
        'search.showLineNumbers': {
            type: 'boolean',
            default: false,
            description: nls.localize(
                'search.showLineNumbers',
                'Controls whether to show line numbers for search results.'
            )
        },
        'search.actionsPosition': {
            type: 'string',
            enum: ['auto', 'right'],
            enumDescriptions: [
                nls.localize(
                    'search.actionsPositionAuto',
                    'Position the actionbar to the right when the Search view is narrow, and immediately after the content when the Search view is wide.'
                ),
                nls.localize('search.actionsPositionRight', 'Always position the actionbar to the right.')
            ],
            default: 'right',
            description: nls.localize(
                'search.actionsPosition',
                'Controls the positioning of the actionbar on rows in the Search view.'
            )
        },
        'search.seedWithNearestWord': {
            type: 'boolean',
            default: false,
            description: nls.localize(
                'search.seedWithNearestWord',
                'Enable seeding search from the word nearest the cursor when the active editor has no selection.'
            )
        },
        'search.seedOnFocus': {
            type: 'boolean',
            default: false,
            markdownDescription: nls.localize(
                'search.seedOnFocus',
                "Update the search query to the editor's selected text when focusing the Search view. This happens either on click or when triggering the `workbench.views.search.focus` command."
            )
        },
        'search.decorations.colors': {
            type: 'boolean',
            description: nls.localize(
                'search.decorations.colors',
                'Controls whether search file decorations should use colors.'
            ),
            default: true
        },
        'search.decorations.badges': {
            type: 'boolean',
            description: nls.localize(
                'search.decorations.badges',
                'Controls whether search file decorations should use badges.'
            ),
            default: true
        },
        'search.defaultViewMode': {
            type: 'string',
            enum: [ViewMode.Tree, ViewMode.List],
            default: ViewMode.List,
            enumDescriptions: [
                nls.localize('scm.defaultViewMode.tree', 'Shows search results as a tree.'),
                nls.localize('scm.defaultViewMode.list', 'Shows search results as a list.')
            ],
            description: nls.localize('search.defaultViewMode', 'Controls the default search result view mode.')
        },
        'search.quickAccess.preserveInput': {
            type: 'boolean',
            description: nls.localize(
                'search.quickAccess.preserveInput',
                'Controls whether the last typed input to Quick Search should be restored when opening it the next time.'
            ),
            default: false
        },
        'search.experimental.closedNotebookRichContentResults': {
            type: 'boolean',
            description: nls.localize(
                'search.experimental.closedNotebookResults',
                'Show notebook editor rich content results for closed notebooks. Please refresh your search results after changing this setting.'
            ),
            default: false
        },
        'search.experimental.useIgnoreFilesInFindFiles': {
            type: 'boolean',
            default: false,
            markdownDescription: nls.localize(
                'search.experimental.useIgnoreFilesInFindFiles',
                "When enabled, the legacy `findFiles` extension API honors the user's `#search.useIgnoreFiles#` setting instead of always ignoring `.gitignore`. Extensions that explicitly pass `null` as the `exclude` argument still get unfiltered results. Telemetry is emitted regardless of this setting to help decide future defaults."
            ),
            tags: ['experimental']
        }
    }
});

CommandsRegistry.registerCommand('_executeWorkspaceSymbolProvider', async function (accessor, ...args): Promise<
    IWorkspaceSymbol[]
> {
    const [query] = args;
    assertType(typeof query === 'string');
    const result = await getWorkspaceSymbols(query);
    return result.map((item) => item.symbol);
});

// todo: @andreamah get rid of this after a few iterations
Registry.as<IConfigurationMigrationRegistry>(Extensions.ConfigurationMigration).registerConfigurationMigrations([
    {
        key: 'search.experimental.quickAccess.preserveInput',
        migrateFn: (value, _accessor) => [
            ['search.quickAccess.preserveInput', { value }],
            ['search.experimental.quickAccess.preserveInput', { value: undefined }]
        ]
    }
]);

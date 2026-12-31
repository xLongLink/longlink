/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'assert';

import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ILanguageConfigurationService } from '@vswork/editor/common/languages/languageConfigurationRegistry.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { TestLanguageConfigurationService } from '@vswork/editor/tests/common/modes/testLanguageConfigurationService.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';
import { ILabelService } from '@vswork/platform/label/common/label.js';
import { ILogService, NullLogService } from '@vswork/platform/log/common/log.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { TestWorkspace } from '@vswork/platform/tests/workspace/common/testWorkspace.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { UriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentityService.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { INotebookEditorService } from '../../../../../../src/vs/workbench/contrib/notebook/browser/services/notebookEditorService.js';
import { NotebookCompatibleFileMatch } from '../../../../../../src/vs/workbench/contrib/search/browser/notebookSearch/notebookSearchModel.js';
import { INotebookFileInstanceMatch } from '../../../../../../src/vs/workbench/contrib/search/browser/notebookSearch/notebookSearchModelBase.js';
import { searchComparer, searchMatchComparer } from '../../../../../../src/vs/workbench/contrib/search/browser/searchCompare.js';
import { FolderMatchImpl } from '../../../../../../src/vs/workbench/contrib/search/browser/searchTreeModel/folderMatch.js';
import { MatchImpl } from '../../../../../../src/vs/workbench/contrib/search/browser/searchTreeModel/match.js';
import { SearchModelImpl } from '../../../../../../src/vs/workbench/contrib/search/browser/searchTreeModel/searchModel.js';
import {
    FILE_MATCH_PREFIX,
    ISearchResult,
    ISearchTreeFolderMatch,
    ITextSearchHeading,
    MATCH_PREFIX
} from '../../../../../../src/vs/workbench/contrib/search/browser/searchTreeModel/searchTreeCommon.js';
import {
    IFileMatch,
    ITextSearchMatch,
    OneLineRange,
    QueryType,
    SearchSortOrder
} from '../../../../../../src/vs/workbench/services/search/common/search.js';
import { TestContextService } from '../../../common/workbenchTestServices.js';
import { MockLabelService } from '../../../services/label/common/mockLabelService.js';
import {
    createFileUriFromPathFromRoot,
    getRootName,
    stubModelService,
    stubNotebookEditorService
} from './searchTestCommon.js';

suite('Search - Viewlet', () => {
    let instantiation: TestInstantiationService;
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    setup(() => {
        instantiation = new TestInstantiationService();
        instantiation.stub(ILanguageConfigurationService, TestLanguageConfigurationService);
        instantiation.stub(
            IModelService,
            stubModelService(instantiation, (e) => store.add(e))
        );
        instantiation.stub(
            INotebookEditorService,
            stubNotebookEditorService(instantiation, (e) => store.add(e))
        );

        instantiation.set(IWorkspaceContextService, new TestContextService(TestWorkspace));
        const fileService = new FileService(new NullLogService());
        store.add(fileService);
        const uriIdentityService = new UriIdentityService(fileService);
        store.add(uriIdentityService);
        instantiation.stub(IUriIdentityService, uriIdentityService);
        instantiation.stub(ILabelService, new MockLabelService());
        instantiation.stub(ILogService, new NullLogService());
    });

    teardown(() => {
        instantiation.dispose();
    });

    test('Data Source', function () {
        const result: ISearchResult = aSearchResult();
        result.query = {
            type: QueryType.Text,
            contentPattern: { pattern: 'foo' },
            folderQueries: [{ folder: createFileUriFromPathFromRoot() }]
        };

        result.add(
            [
                {
                    resource: createFileUriFromPathFromRoot('/foo'),
                    results: [
                        {
                            previewText: 'bar',
                            rangeLocations: [
                                {
                                    preview: { startLineNumber: 0, startColumn: 0, endLineNumber: 0, endColumn: 1 },
                                    source: { startLineNumber: 1, startColumn: 0, endLineNumber: 1, endColumn: 1 }
                                }
                            ]
                        }
                    ]
                }
            ],
            '',
            false
        );

        const fileMatch = result.matches()[0];
        const lineMatch = fileMatch.matches()[0];

        assert.strictEqual(fileMatch.id(), FILE_MATCH_PREFIX + URI.file(`${getRootName()}/foo`).toString());
        assert.strictEqual(
            lineMatch.id(),
            `${MATCH_PREFIX}${URI.file(`${getRootName()}/foo`).toString()}>[2,1 -> 2,2]b`
        );
    });

    test('Comparer', () => {
        const fileMatch1 = aFileMatch('/foo');
        const fileMatch2 = aFileMatch('/with/path');
        const fileMatch3 = aFileMatch('/with/path/foo');
        const lineMatch1 = new MatchImpl(
            fileMatch1,
            ['bar'],
            new OneLineRange(0, 1, 1),
            new OneLineRange(0, 1, 1),
            false
        );
        const lineMatch2 = new MatchImpl(
            fileMatch1,
            ['bar'],
            new OneLineRange(0, 1, 1),
            new OneLineRange(2, 1, 1),
            false
        );
        const lineMatch3 = new MatchImpl(
            fileMatch1,
            ['bar'],
            new OneLineRange(0, 1, 1),
            new OneLineRange(2, 1, 1),
            false
        );

        assert(searchMatchComparer(fileMatch1, fileMatch2) < 0);
        assert(searchMatchComparer(fileMatch2, fileMatch1) > 0);
        assert(searchMatchComparer(fileMatch1, fileMatch1) === 0);
        assert(searchMatchComparer(fileMatch2, fileMatch3) < 0);

        assert(searchMatchComparer(lineMatch1, lineMatch2) < 0);
        assert(searchMatchComparer(lineMatch2, lineMatch1) > 0);
        assert(searchMatchComparer(lineMatch2, lineMatch3) === 0);
    });

    test('Advanced Comparer', () => {
        const fileMatch1 = aFileMatch('/with/path/foo10');
        const fileMatch2 = aFileMatch('/with/path2/foo1');
        const fileMatch3 = aFileMatch('/with/path/bar.a');
        const fileMatch4 = aFileMatch('/with/path/bar.b');

        // By default, path < path2
        assert(searchMatchComparer(fileMatch1, fileMatch2) < 0);
        // By filenames, foo10 > foo1
        assert(searchMatchComparer(fileMatch1, fileMatch2, SearchSortOrder.FileNames) > 0);
        // By type, bar.a < bar.b
        assert(searchMatchComparer(fileMatch3, fileMatch4, SearchSortOrder.Type) < 0);
    });

    test('Cross-type Comparer', () => {
        const searchResult = aSearchResult();
        const folderMatch1 = aFolderMatch('/voo', 0, searchResult.plainTextSearchResult);
        const folderMatch2 = aFolderMatch('/with', 1, searchResult.plainTextSearchResult);

        const fileMatch1 = aFileMatch('/voo/foo.a', folderMatch1);
        const fileMatch2 = aFileMatch('/with/path.c', folderMatch2);
        const fileMatch3 = aFileMatch('/with/path/bar.b', folderMatch2);

        const lineMatch1 = new MatchImpl(
            fileMatch1,
            ['bar'],
            new OneLineRange(0, 1, 1),
            new OneLineRange(0, 1, 1),
            false
        );
        const lineMatch2 = new MatchImpl(
            fileMatch1,
            ['bar'],
            new OneLineRange(0, 1, 1),
            new OneLineRange(2, 1, 1),
            false
        );

        const lineMatch3 = new MatchImpl(
            fileMatch2,
            ['barfoo'],
            new OneLineRange(0, 1, 1),
            new OneLineRange(0, 1, 1),
            false
        );
        const lineMatch4 = new MatchImpl(
            fileMatch2,
            ['fooooo'],
            new OneLineRange(0, 1, 1),
            new OneLineRange(2, 1, 1),
            false
        );

        const lineMatch5 = new MatchImpl(
            fileMatch3,
            ['foobar'],
            new OneLineRange(0, 1, 1),
            new OneLineRange(2, 1, 1),
            false
        );

        /***
         * Structure would take the following form:
         *
         *	folderMatch1 (voo)
         *		> fileMatch1 (/foo.a)
         *			>> lineMatch1
         *			>> lineMatch2
         *	folderMatch2 (with)
         *		> fileMatch2 (/path.c)
         *			>> lineMatch4
         *			>> lineMatch5
         *		> fileMatch3 (/path/bar.b)
         *			>> lineMatch3
         *
         */

        // for these, refer to diagram above
        assert(searchComparer(fileMatch1, fileMatch3) < 0);
        assert(searchComparer(fileMatch2, fileMatch3) < 0);
        assert(searchComparer(folderMatch2, fileMatch2) < 0);
        assert(searchComparer(lineMatch4, lineMatch5) < 0);
        assert(searchComparer(lineMatch1, lineMatch3) < 0);
        assert(searchComparer(lineMatch2, folderMatch2) < 0);

        // travel up hierarchy and order of folders take precedence. "voo < with" in indices
        assert(searchComparer(fileMatch1, fileMatch3, SearchSortOrder.FileNames) < 0);
        // bar.b < path.c
        assert(searchComparer(fileMatch3, fileMatch2, SearchSortOrder.FileNames) < 0);
        // lineMatch4's parent is fileMatch2, "bar.b < path.c"
        assert(searchComparer(fileMatch3, lineMatch4, SearchSortOrder.FileNames) < 0);

        // bar.b < path.c
        assert(searchComparer(fileMatch3, fileMatch2, SearchSortOrder.Type) < 0);
        // lineMatch4's parent is fileMatch2, "bar.b < path.c"
        assert(searchComparer(fileMatch3, lineMatch4, SearchSortOrder.Type) < 0);
    });

    function aFileMatch(
        path: string,
        parentFolder?: ISearchTreeFolderMatch,
        ...lineMatches: ITextSearchMatch[]
    ): INotebookFileInstanceMatch {
        const rawMatch: IFileMatch = { resource: URI.file('/' + path), results: lineMatches };
        const fileMatch = instantiation.createInstance(
            NotebookCompatibleFileMatch,
            { pattern: '' },
            undefined,
            undefined,
            parentFolder ?? aFolderMatch('', 0),
            rawMatch,
            null,
            ''
        );
        fileMatch.createMatches();
        store.add(fileMatch);
        return fileMatch;
    }

    function aFolderMatch(path: string, index: number, parent?: ITextSearchHeading): ISearchTreeFolderMatch {
        const searchModel = instantiation.createInstance(SearchModelImpl);
        store.add(searchModel);
        const folderMatch = instantiation.createInstance(
            FolderMatchImpl,
            createFileUriFromPathFromRoot(path),
            path,
            index,
            {
                type: QueryType.Text,
                folderQueries: [{ folder: createFileUriFromPathFromRoot() }],
                contentPattern: { pattern: '' }
            },
            (parent ?? aSearchResult().folderMatches()[0]) as FolderMatchImpl,
            searchModel.searchResult,
            null
        );
        store.add(folderMatch);
        return folderMatch;
    }

    function aSearchResult(): ISearchResult {
        const searchModel = instantiation.createInstance(SearchModelImpl);
        store.add(searchModel);

        searchModel.searchResult.query = {
            type: QueryType.Text,
            folderQueries: [{ folder: createFileUriFromPathFromRoot() }],
            contentPattern: { pattern: '' }
        };
        return searchModel.searchResult;
    }
});

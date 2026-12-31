/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { DeferredPromise, raceCancellationError } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { ResourceSet } from '@vswork/core/common/map.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IPickerQuickAccessItem } from '@vswork/platform/quickinput/browser/pickerQuickAccess.js';
import { IQuickPick, IQuickPickSeparator } from '@vswork/platform/quickinput/common/quickInput.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';
import * as sinon from 'sinon';

import { INotebookEditorService } from '../../../../../../src/vs/workbench/contrib/notebook/browser/services/notebookEditorService.js';
import { INotebookService } from '../../../../../../src/vs/workbench/contrib/notebook/common/notebookService.js';
import { TextSearchQuickAccess } from '../../../../../../src/vs/workbench/contrib/search/browser/quickTextSearch/textSearchQuickAccess.js';
import { INotebookSearchService } from '../../../../../../src/vs/workbench/contrib/search/common/notebookSearch.js';
import {
    ISearchComplete,
    ISearchService,
    OneLineRange,
    TextSearchMatch
} from '../../../../../../src/vs/workbench/services/search/common/search.js';
import { IViewsService } from '../../../../../../src/vs/workbench/services/views/common/viewsService.js';
import { workbenchInstantiationService } from '../../../browser/workbenchTestServices.js';

suite('TextSearchQuickAccess', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('changing the query does not show buffered matches from the previous query', async () => {
        const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            const instantiationService = workbenchInstantiationService(
                {
                    configurationService: () =>
                        new TestConfigurationService({
                            search: { searchOnType: true, quickAccess: { preserveInput: false } },
                            editor: { wordSeparators: '' }
                        })
                },
                store
            );
            instantiationService.stub(IViewsService, {});
            instantiationService.stub(INotebookService, { getNotebookTextModels: () => [] });
            instantiationService.stub(INotebookEditorService, {
                onDidAddNotebookEditor: Event.None,
                retrieveExistingWidgetFromURI: () => undefined
            });
            instantiationService.stub(INotebookSearchService, {
                notebookSearch: () => ({
                    openFilesToScan: new ResourceSet(),
                    allScannedFiles: Promise.resolve(new ResourceSet()),
                    completeData: Promise.resolve({ results: [], messages: [] })
                })
            });
            const folder = instantiationService.get(IWorkspaceContextService).getWorkspace().folders[0].uri;
            const previousCompletion = new DeferredPromise<ISearchComplete>();
            const previousProgress = new DeferredPromise<void>();
            instantiationService.stub(ISearchService, {
                textSearchSplitSyncAsync: (query, token = CancellationToken.None, onProgress) => {
                    if (query.contentPattern.pattern === 'old') {
                        queueMicrotask(() => {
                            onProgress?.({
                                resource: URI.joinPath(folder, 'old.txt'),
                                results: [new TextSearchMatch('old', new OneLineRange(0, 0, 3))]
                            });
                            void previousProgress.complete();
                        });
                        return {
                            syncResults: { results: [], messages: [] },
                            asyncResults: raceCancellationError(previousCompletion.p, token)
                        };
                    }
                    return {
                        syncResults: { results: [], messages: [] },
                        asyncResults: Promise.resolve({ results: [], messages: [] })
                    };
                }
            });
            const changedValue = store.add(new Emitter<string>());
            const currentResults = new DeferredPromise<void>();
            let items: readonly (IPickerQuickAccessItem | IQuickPickSeparator)[] = [];
            const picker = new (class extends mock<IQuickPick<IPickerQuickAccessItem, { useSeparators: true }>>() {
                override value = '%old';
                override activeItems: IPickerQuickAccessItem[] = [];
                override readonly onDidChangeValue = changedValue.event;
                override readonly onDidChangeActive = Event.None;
                override readonly onDidTriggerButton = Event.None;
                override readonly onDidTriggerItemButton = Event.None;
                override readonly onDidTriggerSeparatorButton = Event.None;
                override readonly onDidAccept = Event.None;
                override readonly onWillHide = Event.None;
                override readonly onDidHide = Event.None;
                override get items() {
                    return items;
                }
                override set items(value: readonly (IPickerQuickAccessItem | IQuickPickSeparator)[]) {
                    items = value;
                    if (this.value === '%new' && value.length) {
                        void currentResults.complete();
                    }
                }
            })();
            const provider = store.add(instantiationService.createInstance(TextSearchQuickAccess));
            store.add(provider.provide(picker, CancellationToken.None));
            await previousProgress.p;

            picker.value = '%new';
            changedValue.fire(picker.value);
            await currentResults.p;
            void previousCompletion.complete({ results: [], messages: [] });
            await clock.runAllAsync();

            assert.deepStrictEqual(
                picker.items.map((item) => item.label),
                ['No matching results']
            );
        } finally {
            clock.restore();
        }
    });
});

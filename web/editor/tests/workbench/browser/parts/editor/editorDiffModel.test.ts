/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';

import { DiffEditorInput } from '../../../../../../src/vs/workbench/common/editor/diffEditorInput.js';
import { TextDiffEditorModel } from '../../../../../../src/vs/workbench/common/editor/textDiffEditorModel.js';
import { TextResourceEditorInput } from '../../../../../../src/vs/workbench/common/editor/textResourceEditorInput.js';
import { TestServiceAccessor, workbenchInstantiationService } from '../../workbenchTestServices.js';

suite('TextDiffEditorModel', () => {
    const disposables = new DisposableStore();
    let instantiationService: IInstantiationService;
    let accessor: TestServiceAccessor;

    setup(() => {
        instantiationService = workbenchInstantiationService(undefined, disposables);
        accessor = instantiationService.createInstance(TestServiceAccessor);
    });

    teardown(() => {
        disposables.clear();
    });

    test('basics', async () => {
        disposables.add(
            accessor.textModelResolverService.registerTextModelContentProvider('test', {
                provideTextContent: function (resource: URI): Promise<ITextModel | null> {
                    return asPromise(() => {
                        if (resource.scheme === 'test') {
                            const modelContent = 'Hello Test';
                            const languageSelection = accessor.languageService.createById('json');

                            return disposables.add(
                                accessor.modelService.createModel(modelContent, languageSelection, resource)
                            );
                        }

                        return null;
                    });
                }
            })
        );

        const input = disposables.add(
            instantiationService.createInstance(
                TextResourceEditorInput,
                URI.from({ scheme: 'test', authority: null!, path: 'thePath' }),
                'name',
                'description',
                undefined,
                undefined
            )
        );
        const otherInput = disposables.add(
            instantiationService.createInstance(
                TextResourceEditorInput,
                URI.from({ scheme: 'test', authority: null!, path: 'thePath' }),
                'name2',
                'description',
                undefined,
                undefined
            )
        );
        const diffInput = disposables.add(
            instantiationService.createInstance(DiffEditorInput, 'name', 'description', input, otherInput, undefined)
        );

        let model = disposables.add((await diffInput.resolve()) as TextDiffEditorModel);

        assert(model);
        assert(model instanceof TextDiffEditorModel);

        const diffEditorModel = model.textDiffEditorModel!;
        assert(diffEditorModel.original);
        assert(diffEditorModel.modified);

        model = disposables.add((await diffInput.resolve()) as TextDiffEditorModel);
        assert(model.isResolved());

        assert(diffEditorModel !== model.textDiffEditorModel);
        diffInput.dispose();
        assert(!model.textDiffEditorModel);
    });

    ensureNoDisposablesAreLeakedInTestSuite();
});

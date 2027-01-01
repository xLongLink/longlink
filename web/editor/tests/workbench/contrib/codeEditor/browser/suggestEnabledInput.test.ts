/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { CancellationToken } from '@/vs/base/common/cancellation.js';
import { DisposableStore, toDisposable } from '@/vs/base/common/lifecycle.js';
import { URI } from '@/vs/base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/editor/tests/core/common/utils.js';
import { Position } from '@/vs/editor/common/core/position.js';
import { CompletionTriggerKind } from '@/vs/editor/common/languages.js';
import { ILanguageFeaturesService } from '@/vs/editor/common/services/languageFeatures.js';
import { IModelService } from '@/vs/editor/common/services/model.js';
import {
    IUserInteractionService,
    MockUserInteractionService
} from '@/vs/platform/userInteraction/browser/userInteractionService.js';

import { SuggestEnabledInput } from '@/vs/workbench/contrib/codeEditor/browser/suggestEnabledInput/suggestEnabledInput.js';
import { workbenchInstantiationService } from '@web/editor/tests/workbench/browser/workbenchTestServices.js';

suite('SuggestEnabledInput', function () {
    const disposables = new DisposableStore();

    teardown(() => disposables.clear());

    test('provides completions only for the exact input resource', async function () {
        const instantiationService = workbenchInstantiationService(undefined, disposables);
        instantiationService.stub(IUserInteractionService, new MockUserInteractionService());
        const languageFeaturesService = instantiationService.invokeFunction((accessor) =>
            accessor.get(ILanguageFeaturesService)
        );
        const modelService = instantiationService.invokeFunction((accessor) => accessor.get(IModelService));
        const container = document.body.appendChild(document.createElement('div'));
        disposables.add(toDisposable(() => container.remove()));

        const input = disposables.add(
            instantiationService.createInstance(
                SuggestEnabledInput,
                'suggest-enabled-input',
                container,
                { provideResults: () => ['result'] },
                'Suggestions',
                'test:searchinput',
                {}
            )
        );
        const nestedResourceModel = disposables.add(
            modelService.createModel('', null, URI.parse('test:nested/searchinput'), true)
        );
        const inputModel = input.inputWidget.getModel()!;
        const context = { triggerKind: CompletionTriggerKind.Invoke };

        const provider = languageFeaturesService.completionProvider.all(inputModel).at(-1)!;
        const inputCompletions = await provider.provideCompletionItems(
            inputModel,
            new Position(1, 1),
            context,
            CancellationToken.None
        );
        const nestedCompletions = await provider.provideCompletionItems(
            nestedResourceModel,
            new Position(1, 1),
            context,
            CancellationToken.None
        );

        assert.strictEqual(inputCompletions?.suggestions.length, 1);
        assert.strictEqual(nestedCompletions, undefined);
    });

    ensureNoDisposablesAreLeakedInTestSuite();
});

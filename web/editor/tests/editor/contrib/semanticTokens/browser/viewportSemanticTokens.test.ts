/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise, Barrier, timeout } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Emitter } from '@vswork/core/common/event.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { runWithFakedTimers } from '@vswork/core/tests/common/timeTravelScheduler.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { TestColorTheme, TestThemeService } from '@vswork/platform/tests/theme/common/testThemeService.js';
import { ColorScheme } from '@vswork/platform/theme/common/theme.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';

import { Range } from '../../../../../../src/vs/editor/common/core/range.js';
import {
    DocumentRangeSemanticTokensProvider,
    SemanticTokens,
    SemanticTokensLegend
} from '../../../../../../src/vs/editor/common/languages.js';
import { ILanguageService } from '../../../../../../src/vs/editor/common/languages/language.js';
import { ITextModel } from '../../../../../../src/vs/editor/common/model.js';
import {
    ILanguageFeatureDebounceService,
    LanguageFeatureDebounceService
} from '../../../../../../src/vs/editor/common/services/languageFeatureDebounce.js';
import { ILanguageFeaturesService } from '../../../../../../src/vs/editor/common/services/languageFeatures.js';
import { LanguageFeaturesService } from '../../../../../../src/vs/editor/common/services/languageFeaturesService.js';
import { LanguageService } from '../../../../../../src/vs/editor/common/services/languageService.js';
import { ISemanticTokensStylingService } from '../../../../../../src/vs/editor/common/services/semanticTokensStyling.js';
import { SemanticTokensStylingService } from '../../../../../../src/vs/editor/common/services/semanticTokensStylingService.js';
import { ViewportSemanticTokensContribution } from '../../../../../../src/vs/editor/contrib/semanticTokens/browser/viewportSemanticTokens.js';
import { createTestCodeEditor } from '../../../browser/testCodeEditor.js';
import { createTextModel } from '../../../common/testTextModel.js';

suite('ViewportSemanticTokens', () => {
    const disposables = new DisposableStore();
    let languageService: ILanguageService;
    let languageFeaturesService: ILanguageFeaturesService;
    let serviceCollection: ServiceCollection;

    setup(() => {
        const configService = new TestConfigurationService({ editor: { semanticHighlighting: true } });
        const themeService = new TestThemeService();
        themeService.setTheme(new TestColorTheme({}, ColorScheme.DARK, true));
        languageFeaturesService = new LanguageFeaturesService();
        languageService = disposables.add(new LanguageService(false));

        const logService = new NullLogService();
        const semanticTokensStylingService = new SemanticTokensStylingService(
            themeService,
            logService,
            languageService
        );
        const envService = new (class extends mock<IEnvironmentService>() {
            override isBuilt: boolean = true;
            override isExtensionDevelopment: boolean = false;
        })();
        const languageFeatureDebounceService = new LanguageFeatureDebounceService(logService, envService);

        serviceCollection = new ServiceCollection(
            [ILanguageFeaturesService, languageFeaturesService],
            [ILanguageFeatureDebounceService, languageFeatureDebounceService],
            [ISemanticTokensStylingService, semanticTokensStylingService],
            [IThemeService, themeService],
            [IConfigurationService, configService]
        );
    });

    teardown(() => {
        disposables.clear();
    });

    ensureNoDisposablesAreLeakedInTestSuite();

    test('DocumentRangeSemanticTokens provider onDidChange event should trigger refresh', async () => {
        await runWithFakedTimers({}, async () => {
            disposables.add(languageService.registerLanguage({ id: 'testMode' }));

            const inFirstCall = new Barrier();
            const inRefreshCall = new Barrier();

            const emitter = new Emitter<void>();
            let requestCount = 0;
            disposables.add(
                languageFeaturesService.documentRangeSemanticTokensProvider.register(
                    'testMode',
                    new (class implements DocumentRangeSemanticTokensProvider {
                        onDidChange = emitter.event;
                        getLegend(): SemanticTokensLegend {
                            return { tokenTypes: ['class'], tokenModifiers: [] };
                        }
                        provideDocumentRangeSemanticTokens(
                            _model: ITextModel,
                            _range: Range,
                            _token: CancellationToken
                        ): Promise<SemanticTokens | null> {
                            return asPromise(() => {
                                requestCount++;
                                if (requestCount === 1) {
                                    inFirstCall.open();
                                } else if (requestCount === 2) {
                                    inRefreshCall.open();
                                }
                                return { data: new Uint32Array([0, 1, 1, 1, 1]) };
                            });
                        }
                    })()
                )
            );

            const textModel = disposables.add(createTextModel('Hello world', 'testMode'));
            const editor = disposables.add(createTestCodeEditor(textModel, { serviceCollection }));
            const instantiationService = new TestInstantiationService(serviceCollection);
            disposables.add(instantiationService.createInstance(ViewportSemanticTokensContribution, editor));

            textModel.onBeforeAttached();

            await inFirstCall.wait();

            assert.strictEqual(requestCount, 1, 'Initial request should have been made');

            // Make sure no other requests are made for a little while
            await timeout(1000);
            assert.strictEqual(requestCount, 1, 'No additional requests should have been made');

            // Fire the provider's onDidChange event
            emitter.fire();

            await inRefreshCall.wait();

            assert.strictEqual(
                requestCount,
                2,
                'Provider onDidChange should trigger a refresh of viewport semantic tokens'
            );
        });
    });
});

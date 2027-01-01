/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { TestThemeService } from '@web/tests/editor/platform/theme/common/testThemeService.js';

import { IEditorOptions } from '@/vs/editor/common/config/editorOptions.js';
import { TextModel } from '@/vs/editor/common/model/textModel.js';
import { MonospaceLineBreaksComputerFactory } from '@/vs/editor/common/viewModel/monospaceLineBreaksComputer.js';
import { ViewModel } from '@/vs/editor/common/viewModel/viewModelImpl.js';
import { TestLanguageConfigurationService } from '@web/tests/editor/editor/common/modes/testLanguageConfigurationService.js';
import { createTextModel } from '@web/tests/editor/editor/common/testTextModel.js';
import { TestConfiguration } from '@web/tests/editor/editor/browser/config/testConfiguration.js';

export function testViewModel(
    text: string[],
    options: IEditorOptions,
    callback: (viewModel: ViewModel, model: TextModel, configuration: TestConfiguration) => void
): void {
    const model = createTextModel(text.join('\n'));
    testViewModelOfModel(model, options, callback);
    model.dispose();
}

/**
 * Like {@link testViewModel}, for a model that the caller creates and disposes.
 */
export function testViewModelOfModel(
    model: TextModel,
    options: IEditorOptions,
    callback: (viewModel: ViewModel, model: TextModel, configuration: TestConfiguration) => void
): void {
    const EDITOR_ID = 1;

    const configuration = new TestConfiguration(options);
    const monospaceLineBreaksComputerFactory = MonospaceLineBreaksComputerFactory.create(configuration.options);
    const testLanguageConfigurationService = new TestLanguageConfigurationService();
    const viewModel = new ViewModel(
        EDITOR_ID,
        configuration,
        model,
        monospaceLineBreaksComputerFactory,
        monospaceLineBreaksComputerFactory,
        null!,
        testLanguageConfigurationService,
        new TestThemeService(),
        { setVisibleLines(_visibleLines, _stabilized) {} },
        { batchChanges: (cb) => cb() }
    );

    callback(viewModel, model, configuration);

    viewModel.dispose();
    configuration.dispose();
    testLanguageConfigurationService.dispose();
}

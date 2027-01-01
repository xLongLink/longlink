/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { StopWatch } from '@/vs/base/common/stopwatch.js';
import { URI } from '@/vs/base/common/uri.js';
import { ServicesAccessor } from '@/vs/editor/browser/editorExtensions.js';
import { TokenizationRegistry } from '@/vs/editor/common/languages.js';
import { CommandsRegistry } from '@/vs/platform/commands/common/commands.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';

import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@/vs/workbench/common/contributions.js';
import { ITextFileService } from '@/vs/workbench/services/textfile/common/textfiles.js';
import { ITextMateTokenizationService } from '@/vs/workbench/services/textMate/browser/textMateTokenizationFeature.js';
import { TextMateTokenizationFeature } from '@/vs/workbench/services/textMate/browser/textMateTokenizationFeatureImpl.js';

/**
 * Makes sure the ITextMateTokenizationService is instantiated
 */
class TextMateTokenizationInstantiator implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.textMateTokenizationInstantiator';

    constructor(
        @ITextMateTokenizationService
        _textMateTokenizationService: ITextMateTokenizationService
    ) {}
}

registerSingleton(ITextMateTokenizationService, TextMateTokenizationFeature, InstantiationType.Eager);

registerWorkbenchContribution2(
    TextMateTokenizationInstantiator.ID,
    TextMateTokenizationInstantiator,
    WorkbenchPhase.BlockRestore
);

CommandsRegistry.registerCommand(
    '_workbench.colorizeTextMateTokens',
    async (accessor: ServicesAccessor, resource?: URI): Promise<{ tokenizeTime: number }> => {
        const textModelService = accessor.get(ITextFileService);
        const textModel = resource ? (await textModelService.files.resolve(resource)).textEditorModel : undefined;
        if (!textModel) {
            throw new Error(`Cannot resolve text model for resource ${String(resource)}`);
        }

        const tokenizer = await TokenizationRegistry.getOrCreate(textModel.getLanguageId());
        if (!tokenizer) {
            throw new Error(`Cannot resolve tokenizer for language ${textModel.getLanguageId()}`);
        }

        const stopwatch = new StopWatch();
        let state = tokenizer.getInitialState();
        for (let i = 1; i <= textModel.getLineCount(); i++) {
            state = tokenizer.tokenizeEncoded(textModel.getLineContent(i), true, state).endState;
        }
        stopwatch.stop();
        return { tokenizeTime: stopwatch.elapsed() };
    }
);

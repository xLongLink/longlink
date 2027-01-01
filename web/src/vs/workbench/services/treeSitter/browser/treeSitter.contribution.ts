/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { waitForState } from '@vswork/core/common/observable.js';
import { StopWatch } from '@vswork/core/common/stopwatch.js';
import { URI } from '@vswork/core/common/uri.js';
import { TokenizationTextModelPart } from '@vswork/editor/common/model/tokens/tokenizationTextModelPart.js';
import { TreeSitterSyntaxTokenBackend } from '@vswork/editor/common/model/tokens/treeSitter/treeSitterSyntaxTokenBackend.js';
import { ITreeSitterLibraryService } from '@vswork/editor/common/services/treeSitter/treeSitterLibraryService.js';
import { ITreeSitterThemeService } from '@vswork/editor/common/services/treeSitter/treeSitterThemeService.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';

import { ITextFileService } from '@/vs/workbench/services/textfile/common/textfiles.js';
import { TreeSitterLibraryService } from '@/vs/workbench/services/treeSitter/browser/treeSitterLibraryService.js';
import { TreeSitterThemeService } from '@/vs/workbench/services/treeSitter/browser/treeSitterThemeService.js';

registerSingleton(ITreeSitterLibraryService, TreeSitterLibraryService, InstantiationType.Eager);
registerSingleton(ITreeSitterThemeService, TreeSitterThemeService, InstantiationType.Eager);

CommandsRegistry.registerCommand('_workbench.colorizeTreeSitterTokens', async (accessor, resource: URI) => {
    const model = (await accessor.get(ITextFileService).files.resolve(resource)).textEditorModel;
    if (!model) {
        throw new Error(`Cannot resolve text model for ${resource.toString()}`);
    }
    const backend =
        model.tokenization instanceof TokenizationTextModelPart ? model.tokenization.tokens.get() : undefined;
    if (!(backend instanceof TreeSitterSyntaxTokenBackend)) {
        throw new Error(`Tree-sitter is unavailable for ${model.getLanguageId()}`);
    }

    const tree = await waitForState(backend.tree);
    const tokenizer = await waitForState(backend.tokenizationImpl);
    await waitForState(tree.tree);

    const source = model.getValue();
    const stopwatch = StopWatch.create();
    const parsed = tree.createParsedTreeSync(source);
    const parseTime = stopwatch.elapsed();
    if (!parsed) {
        throw new Error(`Tree-sitter failed to parse ${resource.toString()}`);
    }
    parsed.delete();

    let captureTime = 0;
    let metadataTime = 0;
    for (let line = 1; line <= model.getLineCount(); line++) {
        const tokens = tokenizer.tokenizeEncodedInstrumented(line);
        if (!tokens) {
            throw new Error(`Tree-sitter failed to tokenize line ${line}`);
        }
        captureTime += tokens.captureTime;
        // The metadata timer starts before capture processing.
        metadataTime += tokens.metadataTime - tokens.captureTime;
    }
    return { parseTime, captureTime, metadataTime };
});

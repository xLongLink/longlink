/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { assertType } from '@vswork/core/common/types.js';
import { URI } from '@vswork/core/common/uri.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';

import { IEditorWorkerService } from '@/vs/editor/common/services/editorWorker.js';
import { ILanguageFeaturesService } from '@/vs/editor/common/services/languageFeatures.js';
import { ITextModelService } from '@/vs/editor/common/services/resolverService.js';
import { ITextResourceConfigurationService } from '@/vs/editor/common/services/textResourceConfiguration.js';
import { StructuralDiffs } from '@/vs/editor/contrib/structuralDiff/common/structuralDiff.js';

CommandsRegistry.registerCommand(
    '_executeStructuralDiffProvider',
    async (accessor, originalResource: URI, modifiedResource: URI) => {
        assertType(URI.isUri(originalResource));
        assertType(URI.isUri(modifiedResource));

        const workerService = accessor.get(IEditorWorkerService);
        const configurationService = accessor.get(ITextResourceConfigurationService);
        const languageFeaturesService = accessor.get(ILanguageFeaturesService);
        const modelService = accessor.get(ITextModelService);
        const references = new DisposableStore();
        try {
            const original = references.add(await modelService.createModelReference(originalResource));
            const modified = references.add(await modelService.createModelReference(modifiedResource));
            return await StructuralDiffs.compute(
                workerService,
                configurationService,
                languageFeaturesService.structuralDiffProvider,
                original.object.textEditorModel,
                modified.object.textEditorModel,
                CancellationToken.None
            );
        } finally {
            references.dispose();
        }
    }
);

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { assertType } from '@vswork/core/common/types.js';
import { URI } from '@vswork/core/common/uri.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';

import { ITextModelService } from '@/vs/editor/common/services/resolverService.js';
import { IOutlineModelService } from '@/vs/editor/contrib/documentSymbols/browser/outlineModel.js';

CommandsRegistry.registerCommand('_executeDocumentSymbolProvider', async function (accessor, ...args) {
    const [resource] = args;
    assertType(URI.isUri(resource));

    const outlineService = accessor.get(IOutlineModelService);
    const modelService = accessor.get(ITextModelService);

    const reference = await modelService.createModelReference(resource);
    try {
        return (
            await outlineService.getOrCreate(reference.object.textEditorModel, CancellationToken.None)
        ).getTopLevelSymbols();
    } finally {
        reference.dispose();
    }
});

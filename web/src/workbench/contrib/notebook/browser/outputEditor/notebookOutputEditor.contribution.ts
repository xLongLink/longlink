/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Schemas } from '@/base/common/network.js';
import { URI } from '@/base/common/uri.js';
import { IInstantiationService } from '@/platform/instantiation/common/instantiation.js';
import { IUriIdentityService } from '@/platform/uriIdentity/common/uriIdentity.js';
import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@/workbench/common/contributions.js';
import {
    IEditorResolverService,
    RegisteredEditorPriority
} from '@/workbench/services/editor/common/editorResolverService.js';
import { CellUri } from '@/workbench/contrib/notebook/common/notebookCommon.js';
import { NotebookOutputEditorInput } from '@/workbench/contrib/notebook/browser/outputEditor/notebookOutputEditorInput.js';

export class NotebookOutputEditorContribution implements IWorkbenchContribution {
    static readonly ID = 'workbench.contribution.notebookOutputEditorContribution';

    constructor(
        @IEditorResolverService editorResolverService: IEditorResolverService,
        @IInstantiationService
        private readonly instantiationService: IInstantiationService,
        @IUriIdentityService
        private readonly uriIdentityService: IUriIdentityService
    ) {
        editorResolverService.registerEditor(
            `${Schemas.vscodeNotebookCellOutput}:/**`,
            { id: 'notebookOutputEditor', label: 'Notebook Output Editor', priority: RegisteredEditorPriority.default },
            {
                canSupportResource: (resource: URI) => {
                    if (resource.scheme === Schemas.vscodeNotebookCellOutput) {
                        const params = new URLSearchParams(resource.query);
                        return params.get('openIn') === 'notebookOutputEditor';
                    }
                    return false;
                }
            },
            {
                createEditorInput: ({ resource, options }) => {
                    const outputUriData = CellUri.parseCellOutputUri(resource);
                    if (
                        !outputUriData ||
                        !outputUriData.notebook ||
                        outputUriData.cellIndex === undefined ||
                        outputUriData.outputIndex === undefined ||
                        !outputUriData.outputId
                    ) {
                        throw new Error('Invalid output uri for notebook output editor');
                    }

                    const notebookUri = this.uriIdentityService.asCanonicalUri(outputUriData.notebook);
                    const cellIndex = outputUriData.cellIndex;
                    const outputId = outputUriData.outputId;
                    const outputIndex = outputUriData.outputIndex;

                    const editorInput = this.instantiationService.createInstance(
                        NotebookOutputEditorInput,
                        notebookUri,
                        cellIndex,
                        outputId,
                        outputIndex
                    );
                    return Promise.resolve({ editor: editorInput, options: options });
                }
            }
        );
    }
}

registerWorkbenchContribution2(
    NotebookOutputEditorContribution.ID,
    NotebookOutputEditorContribution,
    WorkbenchPhase.BlockRestore
);

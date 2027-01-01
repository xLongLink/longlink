/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { raceCancellationError } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';
import { localize } from '@vswork/core/nls.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IProgress, IProgressStep } from '@vswork/platform/progress/common/progress.js';

import { NotebookFileWorkingCopyModel } from '@/vs/workbench/contrib/notebook/common/notebookEditorModel.js';
import { extHostCustomer, IExtHostContext } from '@/vs/workbench/services/extensions/common/extHostCustomers.js';
import {
    IStoredFileWorkingCopy,
    IStoredFileWorkingCopyModel
} from '@/vs/workbench/services/workingCopy/common/storedFileWorkingCopy.js';
import {
    IStoredFileWorkingCopySaveParticipant,
    IStoredFileWorkingCopySaveParticipantContext,
    IWorkingCopyFileService
} from '@/vs/workbench/services/workingCopy/common/workingCopyFileService.js';
import { ExtHostContext, ExtHostNotebookDocumentSaveParticipantShape } from '@/vs/workbench/api/common/extHost.protocol.js';

class ExtHostNotebookDocumentSaveParticipant implements IStoredFileWorkingCopySaveParticipant {
    private readonly _proxy: ExtHostNotebookDocumentSaveParticipantShape;

    constructor(extHostContext: IExtHostContext) {
        this._proxy = extHostContext.getProxy(ExtHostContext.ExtHostNotebookDocumentSaveParticipant);
    }

    async participate(
        workingCopy: IStoredFileWorkingCopy<IStoredFileWorkingCopyModel>,
        context: IStoredFileWorkingCopySaveParticipantContext,
        _progress: IProgress<IProgressStep>,
        token: CancellationToken
    ): Promise<void> {
        if (!workingCopy.model || !(workingCopy.model instanceof NotebookFileWorkingCopyModel)) {
            return undefined;
        }

        let _warningTimeout: ReturnType<typeof setTimeout>;

        const p = new Promise<void>((resolve, reject) => {
            _warningTimeout = setTimeout(
                () =>
                    reject(
                        new Error(
                            localize('timeout.onWillSave', 'Aborted onWillSaveNotebookDocument-event after 1750ms')
                        )
                    ),
                1750
            );
            this._proxy
                .$participateInSave(workingCopy.resource, context.reason, token)
                .then((_) => {
                    clearTimeout(_warningTimeout);
                    return undefined;
                })
                .then(resolve, reject);
        });

        return raceCancellationError(p, token);
    }
}

@extHostCustomer
export class SaveParticipant {
    private _saveParticipantDisposable: IDisposable;

    constructor(
        extHostContext: IExtHostContext,
        @IInstantiationService instantiationService: IInstantiationService,
        @IWorkingCopyFileService
        private readonly workingCopyFileService: IWorkingCopyFileService
    ) {
        this._saveParticipantDisposable = this.workingCopyFileService.addSaveParticipant(
            instantiationService.createInstance(ExtHostNotebookDocumentSaveParticipant, extHostContext)
        );
    }

    dispose(): void {
        this._saveParticipantDisposable.dispose();
    }
}

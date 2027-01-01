/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { bufferToStream, VSBuffer } from '@vswork/core/common/buffer.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { AsyncReferenceCollection, IReference, ReferenceCollection } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import { createDecorator, IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';

import { NotebookTextModel } from '@/vs/workbench/contrib/notebook/common/model/notebookTextModel.js';
import { INotebookService } from '@/vs/workbench/contrib/notebook/common/notebookService.js';

export const INotebookOriginalModelReferenceFactory = createDecorator<INotebookOriginalModelReferenceFactory>(
    'INotebookOriginalModelReferenceFactory'
);

export interface INotebookOriginalModelReferenceFactory {
    readonly _serviceBrand: undefined;
    getOrCreate(fileEntry: { readonly originalURI: URI }, viewType: string): Promise<IReference<NotebookTextModel>>;
}

export class OriginalNotebookModelReferenceCollection extends ReferenceCollection<Promise<NotebookTextModel>> {
    private readonly modelsToDispose = new Set<string>();
    constructor(
        @INotebookService private readonly notebookService: INotebookService,
        @ITextModelService private readonly modelService: ITextModelService
    ) {
        super();
    }

    protected override async createReferencedObject(
        key: string,
        fileEntry: { readonly originalURI: URI },
        viewType: string
    ): Promise<NotebookTextModel> {
        this.modelsToDispose.delete(key);
        const uri = fileEntry.originalURI;
        const model = this.notebookService.getNotebookTextModel(uri);
        if (model) {
            return model;
        }
        const modelRef = await this.modelService.createModelReference(uri);
        const bytes = VSBuffer.fromString(modelRef.object.textEditorModel.getValue());
        const stream = bufferToStream(bytes);
        modelRef.dispose();

        return this.notebookService.createNotebookTextModel(viewType, uri, stream);
    }
    protected override destroyReferencedObject(key: string, modelPromise: Promise<NotebookTextModel>): void {
        this.modelsToDispose.add(key);

        (async () => {
            try {
                const model = await modelPromise;

                if (!this.modelsToDispose.has(key)) {
                    // return if model has been acquired again meanwhile
                    return;
                }

                // Finally we can dispose the model
                model.dispose();
            } catch {
                // ignore
            } finally {
                this.modelsToDispose.delete(key); // Untrack as being disposed
            }
        })().catch(onUnexpectedError);
    }
}

export class NotebookOriginalModelReferenceFactory implements INotebookOriginalModelReferenceFactory {
    readonly _serviceBrand: undefined;
    private _resourceModelCollection:
        | (OriginalNotebookModelReferenceCollection & ReferenceCollection<Promise<NotebookTextModel>>) /* TS Fail */
        | undefined = undefined;
    private get resourceModelCollection() {
        if (!this._resourceModelCollection) {
            this._resourceModelCollection = this.instantiationService.createInstance(
                OriginalNotebookModelReferenceCollection
            );
        }

        return this._resourceModelCollection;
    }

    private _asyncModelCollection: AsyncReferenceCollection<NotebookTextModel> | undefined = undefined;
    private get asyncModelCollection() {
        if (!this._asyncModelCollection) {
            this._asyncModelCollection = new AsyncReferenceCollection(this.resourceModelCollection);
        }

        return this._asyncModelCollection;
    }

    constructor(
        @IInstantiationService
        private readonly instantiationService: IInstantiationService
    ) {}

    getOrCreate(fileEntry: { readonly originalURI: URI }, viewType: string): Promise<IReference<NotebookTextModel>> {
        return this.asyncModelCollection.acquire(fileEntry.originalURI.toString(), fileEntry, viewType);
    }
}

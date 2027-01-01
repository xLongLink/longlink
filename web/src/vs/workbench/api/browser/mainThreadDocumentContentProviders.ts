/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationTokenSource } from '@vswork/core/common/cancellation.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { DisposableMap, dispose } from '@vswork/core/common/lifecycle.js';
import { URI, UriComponents } from '@vswork/core/common/uri.js';
import { EditOperation } from '@vswork/editor/common/core/editOperation.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { IEditorWorkerService } from '@vswork/editor/common/services/editorWorker.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ITextModelService } from '@vswork/editor/common/services/resolverService.js';

import { extHostNamedCustomer, IExtHostContext } from '@/vs/workbench/services/extensions/common/extHostCustomers.js';
import {
    ExtHostContext,
    ExtHostDocumentContentProvidersShape,
    MainContext,
    MainThreadDocumentContentProvidersShape
} from '@/vs/workbench/api/common/extHost.protocol.js';

@extHostNamedCustomer(MainContext.MainThreadDocumentContentProviders)
export class MainThreadDocumentContentProviders implements MainThreadDocumentContentProvidersShape {
    private readonly _resourceContentProvider = new DisposableMap<number>();
    private readonly _pendingUpdate = new Map<string, CancellationTokenSource>();
    private readonly _proxy: ExtHostDocumentContentProvidersShape;

    constructor(
        extHostContext: IExtHostContext,
        @ITextModelService
        private readonly _textModelResolverService: ITextModelService,
        @ILanguageService private readonly _languageService: ILanguageService,
        @IModelService private readonly _modelService: IModelService,
        @IEditorWorkerService
        private readonly _editorWorkerService: IEditorWorkerService
    ) {
        this._proxy = extHostContext.getProxy(ExtHostContext.ExtHostDocumentContentProviders);
    }

    dispose(): void {
        this._resourceContentProvider.dispose();
        dispose(this._pendingUpdate.values());
    }

    $registerTextContentProvider(handle: number, scheme: string): void {
        const registration = this._textModelResolverService.registerTextModelContentProvider(scheme, {
            provideTextContent: (uri: URI): Promise<ITextModel | null> => {
                return this._proxy.$provideTextDocumentContent(handle, uri).then((value) => {
                    if (typeof value === 'string') {
                        const firstLineText = value.substr(0, 1 + value.search(/\r?\n/));
                        const languageSelection = this._languageService.createByFilepathOrFirstLine(uri, firstLineText);
                        return this._modelService.createModel(value, languageSelection, uri);
                    }
                    return null;
                });
            }
        });
        this._resourceContentProvider.set(handle, registration);
    }

    $unregisterTextContentProvider(handle: number): void {
        this._resourceContentProvider.deleteAndDispose(handle);
    }

    async $onVirtualDocumentChange(uri: UriComponents, value: string): Promise<void> {
        const model = this._modelService.getModel(URI.revive(uri));
        if (!model) {
            return;
        }

        // cancel and dispose an existing update
        const pending = this._pendingUpdate.get(model.id);
        pending?.cancel();

        // create and keep update token
        const myToken = new CancellationTokenSource();
        this._pendingUpdate.set(model.id, myToken);

        try {
            const edits = await this._editorWorkerService.computeMoreMinimalEdits(model.uri, [
                { text: value, range: model.getFullModelRange() }
            ]);

            // remove token
            this._pendingUpdate.delete(model.id);

            if (myToken.token.isCancellationRequested) {
                // ignore this
                return;
            }

            if (model.isDisposed()) {
                // model was disposed during the async operation
                return;
            }
            if (edits && edits.length > 0) {
                // use the evil-edit as these models show in readonly-editor only
                model.applyEdits(edits.map((edit) => EditOperation.replace(Range.lift(edit.range), edit.text)));
            }
        } catch (error) {
            onUnexpectedError(error);
        }
    }
}

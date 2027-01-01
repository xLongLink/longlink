/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { DisposableMap, DisposableStore, IDisposable, IReference } from '@vswork/core/common/lifecycle.js';
import { URI, UriComponents } from '@vswork/core/common/uri.js';

import { IQuickDiffModelService, QuickDiffModel } from '@/vs/workbench/contrib/scm/browser/quickDiffModel.js';
import { IQuickDiffService, QuickDiffProvider } from '@/vs/workbench/contrib/scm/common/quickDiff.js';
import { extHostNamedCustomer, IExtHostContext } from '@/vs/workbench/services/extensions/common/extHostCustomers.js';
import {
    ExtHostContext,
    ExtHostQuickDiffShape,
    IDocumentFilterDto,
    ITextEditorChange,
    ITextEditorDiffInformation,
    MainContext,
    MainThreadQuickDiffShape
} from '@/vs/workbench/api/common/extHost.protocol.js';

@extHostNamedCustomer(MainContext.MainThreadQuickDiff)
export class MainThreadQuickDiff implements MainThreadQuickDiffShape {
    private readonly proxy: ExtHostQuickDiffShape;
    private providerDisposables = new DisposableMap<number, IDisposable>();
    private informationDisposables = new DisposableMap<number, IDisposable>();

    constructor(
        extHostContext: IExtHostContext,
        @IQuickDiffService private readonly quickDiffService: IQuickDiffService,
        @IQuickDiffModelService
        private readonly quickDiffModelService: IQuickDiffModelService
    ) {
        this.proxy = extHostContext.getProxy(ExtHostContext.ExtHostQuickDiff);
    }

    $registerQuickDiffProvider(
        handle: number,
        selector: IDocumentFilterDto[],
        id: string,
        label: string,
        rootUri: UriComponents | undefined
    ): Promise<void> {
        return asPromise(() => {
            const provider: QuickDiffProvider = {
                id,
                label,
                rootUri: URI.revive(rootUri),
                selector,
                kind: 'contributed',
                getOriginalResource: async (uri: URI) => {
                    return URI.revive(await this.proxy.$provideOriginalResource(handle, uri, CancellationToken.None));
                }
            };
            const disposable = this.quickDiffService.addQuickDiffProvider(provider);
            this.providerDisposables.set(handle, disposable);
        });
    }

    $unregisterQuickDiffProvider(handle: number): Promise<void> {
        return asPromise(() => {
            if (this.providerDisposables.has(handle)) {
                this.providerDisposables.deleteAndDispose(handle);
            }
        });
    }

    $createSourceControlDiffInformation(handle: number, uri: UriComponents): Promise<void> {
        return asPromise(() => {
            const resource = URI.revive(uri);
            const reference = this.quickDiffModelService.createQuickDiffModelReference(resource);
            if (!reference) {
                return;
            }

            const store = new DisposableStore();
            store.add(reference);

            store.add(reference.object.onDidChange(() => this.sendSourceControlDiffInformation(handle, reference)));
            this.informationDisposables.set(handle, store);
            this.sendSourceControlDiffInformation(handle, reference);
        });
    }

    $disposeSourceControlDiffInformation(handle: number): Promise<void> {
        return asPromise(() => {
            if (this.informationDisposables.has(handle)) {
                this.informationDisposables.deleteAndDispose(handle);
            }
        });
    }

    private sendSourceControlDiffInformation(handle: number, reference: IReference<QuickDiffModel>): void {
        const model = reference.object;
        const primaryResult = model.getQuickDiffResults().find((result) => result.providerKind === 'primary');
        if (!primaryResult) {
            this.proxy.$acceptSourceControlDiffInformation(handle, undefined);
            return;
        }

        const changes: ITextEditorChange[] = primaryResult.changes2.map((change) => [
            change.original.startLineNumber,
            change.original.endLineNumberExclusive,
            change.modified.startLineNumber,
            change.modified.endLineNumberExclusive
        ]);

        const diffInformation: ITextEditorDiffInformation = {
            documentVersion: model.changesVersionId,
            original: primaryResult.original,
            modified: primaryResult.modified,
            changes
        };
        this.proxy.$acceptSourceControlDiffInformation(handle, diffInformation);
    }

    dispose(): void {
        this.providerDisposables.dispose();
        this.informationDisposables.dispose();
    }
}

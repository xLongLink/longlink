/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { toErrorMessage } from '@vswork/core/common/errorMessage.js';
import { ErrorNoTelemetry, onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable, dispose, IReference } from '@vswork/core/common/lifecycle.js';
import { ResourceMap } from '@vswork/core/common/map.js';
import { Schemas } from '@vswork/core/common/network.js';
import { extUri, IExtUri, toLocalResource } from '@vswork/core/common/resources.js';
import { URI, UriComponents } from '@vswork/core/common/uri.js';
import { ITextModel, shouldSynchronizeModel } from '@vswork/editor/common/model.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import { ISerializedModelContentChangedEvent } from '@vswork/editor/common/textModelEvents.js';
import { FileOperation, IFileService } from '@vswork/platform/files/common/files.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';

import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { IExtHostContext } from '@/vs/workbench/services/extensions/common/extHostCustomers.js';
import { IFilesConfigurationService } from '@/vs/workbench/services/filesConfiguration/common/filesConfigurationService.js';
import { IPathService } from '@/vs/workbench/services/path/common/pathService.js';
import {
    EncodingMode,
    ITextFileEditorModel,
    ITextFileService,
    TextFileResolveReason
} from '@/vs/workbench/services/textfile/common/textfiles.js';
import { IUntitledTextEditorModel } from '@/vs/workbench/services/untitled/common/untitledTextEditorModel.js';
import { IWorkingCopyFileService } from '@/vs/workbench/services/workingCopy/common/workingCopyFileService.js';
import { ExtHostContext, ExtHostDocumentsShape, MainThreadDocumentsShape } from '@/vs/workbench/api/common/extHost.protocol.js';

export class BoundModelReferenceCollection {
    private _data = new Array<{ uri: URI; length: number; dispose(): void }>();
    private _length = 0;

    constructor(
        private readonly _extUri: IExtUri,
        private readonly _maxAge: number = 1000 * 60 * 3, // auto-dispse by age
        private readonly _maxLength: number = 1024 * 1024 * 80, // auto-dispose by total length
        private readonly _maxSize: number = 50 // auto-dispose by number of references
    ) {
        //
    }

    dispose(): void {
        this._data = dispose(this._data);
    }

    remove(uri: URI): void {
        for (const entry of [...this._data] /* copy array because dispose will modify it */) {
            if (this._extUri.isEqualOrParent(entry.uri, uri)) {
                entry.dispose();
            }
        }
    }

    add(uri: URI, ref: IReference<unknown>, length: number = 0): void {
        // const length = ref.object.textEditorModel.getValueLength();
        const dispose = () => {
            const idx = this._data.indexOf(entry);
            if (idx >= 0) {
                this._length -= length;
                ref.dispose();
                clearTimeout(handle);
                this._data.splice(idx, 1);
            }
        };
        const handle = setTimeout(dispose, this._maxAge);
        const entry = { uri, length, dispose };

        this._data.push(entry);
        this._length += length;
        this._cleanup();
    }

    private _cleanup(): void {
        // clean-up wrt total length
        while (this._length > this._maxLength) {
            this._data[0].dispose();
        }
        // clean-up wrt number of documents
        const extraSize = Math.ceil(this._maxSize * 1.2);
        if (this._data.length >= extraSize) {
            dispose(this._data.slice(0, extraSize - this._maxSize));
        }
    }
}

class ModelTracker extends Disposable {
    private _knownVersionId: number;

    constructor(
        private readonly _model: ITextModel,
        private readonly _onIsCaughtUpWithContentChanges: Emitter<URI>,
        private readonly _proxy: ExtHostDocumentsShape,
        private readonly _textFileService: ITextFileService
    ) {
        super();
        this._knownVersionId = this._model.getVersionId();
        this._store.add(
            this._model.onDidChangeContent((e) => {
                this._knownVersionId = e.versionId;
                if (e.detailedReasonsChangeLengths.length !== 1) {
                    onUnexpectedError(
                        new Error(`Unexpected reasons: ${e.detailedReasons.map((r) => r.toString()).join(',')}`)
                    );
                }

                const evt: ISerializedModelContentChangedEvent = {
                    changes: e.changes,
                    isEolChange: e.isEolChange,
                    isUndoing: e.isUndoing,
                    isRedoing: e.isRedoing,
                    isFlush: e.isFlush,
                    eol: e.eol,
                    versionId: e.versionId,
                    detailedReason: e.detailedReasons[0].metadata
                };
                this._proxy.$acceptModelChanged(this._model.uri, evt, this._textFileService.isDirty(this._model.uri));
                if (this.isCaughtUpWithContentChanges()) {
                    this._onIsCaughtUpWithContentChanges.fire(this._model.uri);
                }
            })
        );
    }

    isCaughtUpWithContentChanges(): boolean {
        return this._model.getVersionId() === this._knownVersionId;
    }
}

export class MainThreadDocuments extends Disposable implements MainThreadDocumentsShape {
    private _onIsCaughtUpWithContentChanges = this._store.add(new Emitter<URI>());
    readonly onIsCaughtUpWithContentChanges = this._onIsCaughtUpWithContentChanges.event;

    private readonly _proxy: ExtHostDocumentsShape;
    private readonly _modelTrackers = new ResourceMap<ModelTracker>();
    private readonly _modelReadonlyStates = new ResourceMap<boolean>();
    private readonly _modelReferenceCollection: BoundModelReferenceCollection;

    constructor(
        extHostContext: IExtHostContext,
        @IModelService private readonly _modelService: IModelService,
        @ITextFileService private readonly _textFileService: ITextFileService,
        @IFileService private readonly _fileService: IFileService,
        @IFilesConfigurationService
        private readonly _filesConfigurationService: IFilesConfigurationService,
        @ITextModelService
        private readonly _textModelResolverService: ITextModelService,
        @IWorkbenchEnvironmentService
        private readonly _environmentService: IWorkbenchEnvironmentService,
        @IUriIdentityService
        private readonly _uriIdentityService: IUriIdentityService,
        @IWorkingCopyFileService workingCopyFileService: IWorkingCopyFileService,
        @IPathService private readonly _pathService: IPathService
    ) {
        super();

        this._modelReferenceCollection = this._store.add(new BoundModelReferenceCollection(_uriIdentityService.extUri));

        this._proxy = extHostContext.getProxy(ExtHostContext.ExtHostDocuments);

        this._store.add(_modelService.onModelLanguageChanged(this._onModelModeChanged.bind(this)));

        this._store.add(
            _textFileService.files.onDidSave((e) => {
                if (this._shouldHandleFileEvent(e.model.resource)) {
                    this._proxy.$acceptModelSaved(e.model.resource);
                }
            })
        );
        this._store.add(
            _textFileService.files.onDidChangeDirty((m) => {
                if (this._shouldHandleFileEvent(m.resource)) {
                    this._proxy.$acceptDirtyStateChanged(m.resource, m.isDirty());
                }
            })
        );
        this._store.add(
            _textFileService.files.onDidChangeReadonly((m) => {
                this._updateReadonlyState(m.resource);
            })
        );
        this._store.add(
            _filesConfigurationService.onDidChangeReadonly(() => {
                for (const uri of this._modelReadonlyStates.keys()) {
                    this._updateReadonlyState(uri);
                }
            })
        );
        this._store.add(
            _fileService.onDidChangeFileSystemProviderCapabilities((e) => {
                this._updateReadonlyStatesForScheme(e.scheme);
            })
        );
        this._store.add(
            _fileService.onDidChangeFileSystemProviderRegistrations((e) => {
                this._updateReadonlyStatesForScheme(e.scheme);
            })
        );
        this._store.add(
            Event.any<ITextFileEditorModel | IUntitledTextEditorModel>(
                _textFileService.files.onDidChangeEncoding,
                _textFileService.untitled.onDidChangeEncoding
            )((m) => {
                if (this._shouldHandleFileEvent(m.resource)) {
                    const encoding = m.getEncoding();
                    if (encoding) {
                        this._proxy.$acceptEncodingChanged(m.resource, encoding);
                    }
                }
            })
        );

        this._store.add(
            workingCopyFileService.onDidRunWorkingCopyFileOperation((e) => {
                const isMove = e.operation === FileOperation.MOVE;
                if (isMove || e.operation === FileOperation.DELETE) {
                    for (const pair of e.files) {
                        const removed = isMove ? pair.source : pair.target;
                        if (removed) {
                            this._modelReferenceCollection.remove(removed);
                        }
                    }
                }
            })
        );
    }

    override dispose(): void {
        dispose(this._modelTrackers.values());
        this._modelTrackers.clear();
        this._modelReadonlyStates.clear();
        super.dispose();
    }

    isDocumentReadonly(resource: URI): boolean {
        if (resource.scheme === Schemas.untitled) {
            return false;
        }
        const textFileModel = this._textFileService.files.get(resource);
        if (textFileModel) {
            return Boolean(textFileModel.isReadonly());
        }
        return Boolean(this._filesConfigurationService.isReadonly(resource));
    }

    private _updateReadonlyState(resource: URI): void {
        if (!this._modelReadonlyStates.has(resource)) {
            return;
        }
        const nextReadonly = this.isDocumentReadonly(resource);
        if (this._modelReadonlyStates.get(resource) !== nextReadonly) {
            this._modelReadonlyStates.set(resource, nextReadonly);
            this._proxy.$acceptReadonlyStateChanged(resource, nextReadonly);
        }
    }

    private _updateReadonlyStatesForScheme(scheme: string): void {
        for (const uri of this._modelReadonlyStates.keys()) {
            if (uri.scheme === scheme) {
                this._updateReadonlyState(uri);
            }
        }
    }

    isCaughtUpWithContentChanges(resource: URI): boolean {
        const tracker = this._modelTrackers.get(resource);
        if (tracker) {
            return tracker.isCaughtUpWithContentChanges();
        }
        return true;
    }

    private _shouldHandleFileEvent(resource: URI): boolean {
        const model = this._modelService.getModel(resource);
        return !!model && shouldSynchronizeModel(model);
    }

    handleModelAdded(model: ITextModel, isReadonly?: boolean): void {
        // Same filter as in mainThreadEditorsTracker
        if (!shouldSynchronizeModel(model)) {
            // don't synchronize too large models
            return;
        }
        this._modelTrackers.set(
            model.uri,
            new ModelTracker(model, this._onIsCaughtUpWithContentChanges, this._proxy, this._textFileService)
        );
        this._modelReadonlyStates.set(model.uri, isReadonly ?? this.isDocumentReadonly(model.uri));
    }

    private _onModelModeChanged(event: { model: ITextModel; oldLanguageId: string }): void {
        const { model } = event;
        if (!this._modelTrackers.has(model.uri)) {
            return;
        }
        this._proxy.$acceptModelLanguageChanged(model.uri, model.getLanguageId());
    }

    handleModelRemoved(modelUrl: URI): void {
        if (!this._modelTrackers.has(modelUrl)) {
            return;
        }
        this._modelTrackers.get(modelUrl)!.dispose();
        this._modelTrackers.delete(modelUrl);
        this._modelReadonlyStates.delete(modelUrl);
    }

    // --- from extension host process

    async $trySaveDocument(uri: UriComponents): Promise<boolean> {
        const target = await this._textFileService.save(URI.revive(uri));
        return Boolean(target);
    }

    async $tryOpenDocument(uriData: UriComponents, options?: { encoding?: string }): Promise<URI> {
        const inputUri = URI.revive(uriData);
        if (!inputUri.scheme || !(inputUri.fsPath || inputUri.authority)) {
            throw new ErrorNoTelemetry(`Invalid uri. Scheme and authority or path must be set.`);
        }

        const canonicalUri = this._uriIdentityService.asCanonicalUri(inputUri);

        let promise: Promise<URI>;
        switch (canonicalUri.scheme) {
            case Schemas.untitled:
                promise = this._handleUntitledScheme(canonicalUri, options);
                break;
            case Schemas.file:
            default:
                promise = this._handleAsResourceInput(canonicalUri, options);
                break;
        }

        let documentUri: URI | undefined;
        try {
            documentUri = await promise;
        } catch (err) {
            throw new ErrorNoTelemetry(`cannot open ${canonicalUri.toString()}. Detail: ${toErrorMessage(err)}`);
        }
        if (!documentUri) {
            throw new ErrorNoTelemetry(`cannot open ${canonicalUri.toString()}`);
        } else if (!extUri.isEqual(documentUri, canonicalUri)) {
            throw new ErrorNoTelemetry(
                `cannot open ${canonicalUri.toString()}. Detail: Actual document opened as ${documentUri.toString()}`
            );
        } else if (!this._modelTrackers.has(canonicalUri)) {
            throw new ErrorNoTelemetry(
                `cannot open ${canonicalUri.toString()}. Detail: Files above 50MB cannot be synchronized with extensions.`
            );
        } else {
            return canonicalUri;
        }
    }

    $tryCreateDocument(options?: { language?: string; content?: string; encoding?: string }): Promise<URI> {
        return this._doCreateUntitled(undefined, options);
    }

    private async _handleAsResourceInput(uri: URI, options?: { encoding?: string }): Promise<URI> {
        if (options?.encoding) {
            const model = await this._textFileService.files.resolve(uri, {
                encoding: options.encoding,
                reason: TextFileResolveReason.REFERENCE
            });
            if (model.isDirty()) {
                throw new ErrorNoTelemetry(
                    `Cannot re-open a dirty text document with different encoding. Save it first.`
                );
            }
            await model.setEncoding(options.encoding, EncodingMode.Decode);
        }

        const ref = await this._textModelResolverService.createModelReference(uri);
        this._modelReferenceCollection.add(uri, ref, ref.object.textEditorModel.getValueLength());
        return ref.object.textEditorModel.uri;
    }

    private async _handleUntitledScheme(uri: URI, options?: { encoding?: string }): Promise<URI> {
        const asLocalUri = toLocalResource(
            uri,
            this._environmentService.remoteAuthority,
            this._pathService.defaultUriScheme
        );
        const exists = await this._fileService.exists(asLocalUri);
        if (exists) {
            // don't create a new file ontop of an existing file
            return Promise.reject(new Error('file already exists'));
        }
        return await this._doCreateUntitled(uri.path ? uri : undefined, options);
    }

    private async _doCreateUntitled(
        associatedResource?: URI,
        options?: { language?: string; content?: string; encoding?: string }
    ): Promise<URI> {
        const model = this._textFileService.untitled.create({
            associatedResource,
            languageId: options?.language,
            initialValue: options?.content,
            encoding: options?.encoding,
            origin: 'extensionApi'
        });
        if (options?.encoding) {
            await model.setEncoding(options.encoding);
        }
        const resource = model.resource;
        const ref = await this._textModelResolverService.createModelReference(resource);
        if (!this._modelTrackers.has(resource)) {
            ref.dispose();
            throw new Error(`expected URI ${resource.toString()} to have come to LIFE`);
        }
        this._modelReferenceCollection.add(resource, ref, ref.object.textEditorModel.getValueLength());
        Event.once(model.onDidRevert)(() => this._modelReferenceCollection.remove(resource));
        this._proxy.$acceptDirtyStateChanged(resource, true); // mark as dirty
        return resource;
    }
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { dispose, IDisposable, IReference } from '@vswork/core/common/lifecycle.js';
import { ResourceMap } from '@vswork/core/common/map.js';
import { URI } from '@vswork/core/common/uri.js';
import { ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import { ResourceTextEdit } from '@vswork/editor/browser/services/bulkEditService.js';
import { EditOperation, ISingleEditOperation } from '@vswork/editor/common/core/editOperation.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { Selection } from '@vswork/editor/common/core/selection.js';
import { EndOfLineSequence, ITextModel } from '@vswork/editor/common/model.js';
import { MultiModelEditStackElement, SingleModelEditStackElement } from '@vswork/editor/common/model/editStack.js';
import { IEditorWorkerService } from '@vswork/editor/common/services/editorWorker.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { IResolvedTextEditorModel, ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import { TextModelEditSource } from '@vswork/editor/common/textModelEditSource.js';
import { IProgress } from '@vswork/platform/progress/common/progress.js';
import { IUndoRedoService, UndoRedoGroup, UndoRedoSource } from '@vswork/platform/undoRedo/common/undoRedo.js';

type ValidationResult = { canApply: true } | { canApply: false; reason: URI };

class ModelEditTask implements IDisposable {
    readonly model: ITextModel;

    private _expectedModelVersionId: number | undefined;
    protected _edits: ISingleEditOperation[];
    protected _newEol: EndOfLineSequence | undefined;

    constructor(private readonly _modelReference: IReference<IResolvedTextEditorModel>) {
        this.model = this._modelReference.object.textEditorModel;
        this._edits = [];
    }

    dispose() {
        this._modelReference.dispose();
    }

    isNoOp() {
        if (this._edits.length > 0) {
            // contains textual edits
            return false;
        }
        if (this._newEol !== undefined && this._newEol !== this.model.getEndOfLineSequence()) {
            // contains an eol change that is a real change
            return false;
        }
        return true;
    }

    addEdit(resourceEdit: ResourceTextEdit): void {
        this._expectedModelVersionId = resourceEdit.versionId;
        const { textEdit } = resourceEdit;

        if (typeof textEdit.eol === 'number') {
            // honor eol-change
            this._newEol = textEdit.eol;
        }
        if (!textEdit.range && !textEdit.text) {
            // lacks both a range and the text
            return;
        }
        if (Range.isEmpty(textEdit.range) && !textEdit.text) {
            // no-op edit (replace empty range with empty text)
            return;
        }

        // create edit operation
        let range: Range;
        if (!textEdit.range) {
            range = this.model.getFullModelRange();
        } else {
            range = Range.lift(textEdit.range);
        }
        this._edits.push(EditOperation.replaceMove(range, textEdit.text));
    }

    validate(): ValidationResult {
        if (
            typeof this._expectedModelVersionId === 'undefined' ||
            this.model.getVersionId() === this._expectedModelVersionId
        ) {
            return { canApply: true };
        }
        return { canApply: false, reason: this.model.uri };
    }

    getBeforeCursorState(): Selection[] | null {
        return null;
    }

    apply(reason?: TextModelEditSource): void {
        if (this._edits.length > 0) {
            this._edits = this._edits.sort((a, b) => Range.compareRangesUsingStarts(a.range, b.range));
            this.model.pushEditOperations(null, this._edits, () => null, undefined, reason);
        }
        if (this._newEol !== undefined) {
            this.model.pushEOL(this._newEol);
        }
    }
}

class EditorEditTask extends ModelEditTask {
    private readonly _editor: ICodeEditor;

    constructor(modelReference: IReference<IResolvedTextEditorModel>, editor: ICodeEditor) {
        super(modelReference);
        this._editor = editor;
    }

    override getBeforeCursorState(): Selection[] | null {
        return this._canUseEditor() ? this._editor.getSelections() : null;
    }

    override apply(reason?: TextModelEditSource): void {
        // Check that the editor is still for the wanted model. It might have changed in the
        // meantime and that means we cannot use the editor anymore (instead we perform the edit through the model)
        if (!this._canUseEditor()) {
            super.apply();
            return;
        }

        if (this._edits.length > 0) {
            this._edits.sort((a, b) => Range.compareRangesUsingStarts(a.range, b.range));
            this._editor.executeEdits(reason, this._edits);
        }
        if (this._newEol !== undefined) {
            if (this._editor.hasModel()) {
                this._editor.getModel().pushEOL(this._newEol);
            }
        }
    }

    private _canUseEditor(): boolean {
        return this._editor?.getModel()?.uri.toString() === this.model.uri.toString();
    }
}

function applySingleModelEditWithUndoStops(
    model: ITextModel,
    label: string,
    code: string,
    beforeCursorState: Selection[] | null,
    undoRedoService: IUndoRedoService,
    undoRedoGroup: UndoRedoGroup,
    undoRedoSource: UndoRedoSource | undefined,
    undoStopBefore: boolean,
    undoStopAfter: boolean,
    applyEdits: () => void
): void {
    if (undoStopBefore) {
        model.pushStackElement();
    }
    const lastElement = !undoStopBefore ? undoRedoService.getLastElement(model.uri) : null;
    let singleModelEditStackElement: SingleModelEditStackElement;
    if (lastElement instanceof SingleModelEditStackElement && lastElement.canAppend(model)) {
        singleModelEditStackElement = lastElement;
    } else {
        singleModelEditStackElement = new SingleModelEditStackElement(label, code, model, beforeCursorState);
        undoRedoService.pushElement(singleModelEditStackElement, undoRedoGroup, undoRedoSource);
    }
    applyEdits();
    if (undoStopAfter) {
        singleModelEditStackElement.close();
    }
}

export interface IBulkTextEditStep {
    readonly edits: readonly ResourceTextEdit[];
    readonly undoStopBefore: boolean;
    readonly undoStopAfter: boolean;
}

export class BulkTextEditSequence {
    constructor(
        private readonly _label: string,
        private readonly _code: string,
        private readonly _undoRedoSource: UndoRedoSource | undefined,
        private readonly _token: CancellationToken,
        private readonly _resource: URI,
        private readonly _expectedVersionId: number | undefined,
        private readonly _steps: readonly IBulkTextEditStep[],
        @IModelService private readonly _modelService: IModelService,
        @ITextModelService
        private readonly _textModelResolverService: ITextModelService,
        @IUndoRedoService private readonly _undoRedoService: IUndoRedoService
    ) {}

    async apply(reason?: TextModelEditSource): Promise<readonly URI[]> {
        if (typeof this._expectedVersionId === 'number') {
            const existing = this._modelService.getModel(this._resource);
            if (existing && existing.getVersionId() !== this._expectedVersionId) {
                throw new Error(`${existing.uri.toString()} has changed in the meantime`);
            }
        }

        const ref = await this._textModelResolverService.createModelReference(this._resource);
        try {
            if (this._token.isCancellationRequested) {
                return [];
            }

            const model = ref.object.textEditorModel;
            if (typeof this._expectedVersionId === 'number' && model.getVersionId() !== this._expectedVersionId) {
                throw new Error(`${model.uri.toString()} has changed in the meantime`);
            }

            let appliedAny = false;
            for (const step of this._steps) {
                const task = new ModelEditTask({ object: ref.object, dispose: () => {} });
                for (const edit of step.edits) {
                    task.addEdit(edit);
                }
                if (task.isNoOp()) {
                    continue;
                }
                applySingleModelEditWithUndoStops(
                    model,
                    this._label,
                    this._code,
                    task.getBeforeCursorState(),
                    this._undoRedoService,
                    UndoRedoGroup.None,
                    this._undoRedoSource,
                    step.undoStopBefore,
                    step.undoStopAfter,
                    () => task.apply(reason)
                );
                appliedAny = true;
            }
            return appliedAny ? [model.uri] : [];
        } finally {
            ref.dispose();
        }
    }
}

export class BulkTextEdits {
    private readonly _edits = new ResourceMap<ResourceTextEdit[]>();

    constructor(
        private readonly _label: string,
        private readonly _code: string,
        private readonly _editor: ICodeEditor | undefined,
        private readonly _undoRedoGroup: UndoRedoGroup,
        private readonly _undoRedoSource: UndoRedoSource | undefined,
        private readonly _progress: IProgress<void>,
        private readonly _token: CancellationToken,
        edits: ResourceTextEdit[],
        private readonly _undoStopBefore: boolean,
        private readonly _undoStopAfter: boolean,
        @IEditorWorkerService private readonly _editorWorker: IEditorWorkerService,
        @IModelService private readonly _modelService: IModelService,
        @ITextModelService
        private readonly _textModelResolverService: ITextModelService,
        @IUndoRedoService private readonly _undoRedoService: IUndoRedoService
    ) {
        for (const edit of edits) {
            let array = this._edits.get(edit.resource);
            if (!array) {
                array = [];
                this._edits.set(edit.resource, array);
            }
            array.push(edit);
        }
    }

    private _validateBeforePrepare(): void {
        // First check if loaded models were not changed in the meantime
        for (const array of this._edits.values()) {
            for (const edit of array) {
                if (typeof edit.versionId === 'number') {
                    const model = this._modelService.getModel(edit.resource);
                    if (model && model.getVersionId() !== edit.versionId) {
                        // model changed in the meantime
                        throw new Error(`${model.uri.toString()} has changed in the meantime`);
                    }
                }
            }
        }
    }

    private async _createEditsTasks(): Promise<ModelEditTask[]> {
        const tasks: ModelEditTask[] = [];
        const promises: Promise<void>[] = [];

        for (const [key, edits] of this._edits) {
            const promise = this._textModelResolverService.createModelReference(key).then(async (ref) => {
                let task: ModelEditTask;
                let makeMinimal = false;
                if (this._editor?.getModel()?.uri.toString() === ref.object.textEditorModel.uri.toString()) {
                    task = new EditorEditTask(ref, this._editor);
                    makeMinimal = true;
                } else {
                    task = new ModelEditTask(ref);
                }
                tasks.push(task);

                if (!makeMinimal) {
                    edits.forEach(task.addEdit.bind(task));
                    return;
                }

                // group edits by type (metadata, or simple) and make simple groups more minimal

                const makeGroupMoreMinimal = async (start: number, end: number) => {
                    const oldEdits = edits.slice(start, end);
                    const newEdits = await this._editorWorker.computeMoreMinimalEdits(
                        ref.object.textEditorModel.uri,
                        oldEdits.map((e) => e.textEdit),
                        false
                    );
                    if (!newEdits) {
                        oldEdits.forEach(task.addEdit.bind(task));
                    } else {
                        // All edits in the group have the same version id since we group the edits
                        // in the constructor by the resource URI.
                        const versionId = oldEdits[0]?.versionId;
                        newEdits.forEach((edit) =>
                            task.addEdit(
                                new ResourceTextEdit(ref.object.textEditorModel.uri, edit, versionId, undefined)
                            )
                        );
                    }
                };

                let start = 0;
                let i = 0;
                for (; i < edits.length; i++) {
                    if (edits[i].metadata) {
                        await makeGroupMoreMinimal(start, i); // grouped edits until now
                        task.addEdit(edits[i]); // this edit
                        start = i + 1;
                    }
                }
                await makeGroupMoreMinimal(start, i);
            });
            promises.push(promise);
        }

        await Promise.all(promises);
        return tasks;
    }

    private _validateTasks(tasks: ModelEditTask[]): ValidationResult {
        for (const task of tasks) {
            const result = task.validate();
            if (!result.canApply) {
                return result;
            }
        }
        return { canApply: true };
    }

    async apply(reason?: TextModelEditSource): Promise<readonly URI[]> {
        this._validateBeforePrepare();
        const tasks = await this._createEditsTasks();

        try {
            if (this._token.isCancellationRequested) {
                return [];
            }

            const resources: URI[] = [];
            const validation = this._validateTasks(tasks);
            if (!validation.canApply) {
                throw new Error(`${validation.reason.toString()} has changed in the meantime`);
            }
            if (tasks.length === 1) {
                // This edit touches a single model => keep things simple
                const task = tasks[0];
                if (!task.isNoOp()) {
                    applySingleModelEditWithUndoStops(
                        task.model,
                        this._label,
                        this._code,
                        task.getBeforeCursorState(),
                        this._undoRedoService,
                        this._undoRedoGroup,
                        this._undoRedoSource,
                        this._undoStopBefore,
                        this._undoStopAfter,
                        () => task.apply(reason)
                    );
                    resources.push(task.model.uri);
                }
                this._progress.report(undefined);
            } else {
                // prepare multi model undo element
                for (const task of tasks) {
                    task.model.pushStackElement();
                }
                const multiModelEditStackElement = new MultiModelEditStackElement(
                    this._label,
                    this._code,
                    tasks.map(
                        (t) =>
                            new SingleModelEditStackElement(this._label, this._code, t.model, t.getBeforeCursorState())
                    )
                );
                this._undoRedoService.pushElement(
                    multiModelEditStackElement,
                    this._undoRedoGroup,
                    this._undoRedoSource
                );
                for (const task of tasks) {
                    task.apply();
                    this._progress.report(undefined);
                    resources.push(task.model.uri);
                }
                multiModelEditStackElement.close();
            }

            return resources;
        } finally {
            dispose(tasks);
        }
    }
}

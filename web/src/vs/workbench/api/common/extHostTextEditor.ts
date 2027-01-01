/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ok } from '@vswork/core/common/assert.js';
import { illegalArgument, onUnexpectedError, ReadonlyError } from '@vswork/core/common/errors.js';
import { IdGenerator } from '@vswork/core/common/idGenerator.js';
import { Lazy } from '@vswork/core/common/lazy.js';
import { TextEditorCursorStyle } from '@vswork/editor/common/config/editorOptions.js';
import { ISingleEditOperation } from '@vswork/editor/common/core/editOperation.js';
import { IExtensionDescription } from '@vswork/platform/extensions/common/extensions.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import type * as vscode from 'vscode';

import {
    IResolvedTextEditorConfiguration,
    ITextEditorConfigurationUpdate,
    MainThreadTextEditorsShape
} from '@/vs/workbench/api/common/extHost.protocol.js';
import * as TypeConverters from '@/vs/workbench/api/common/extHostTypeConverters.js';
import {
    EndOfLine,
    Position,
    Range,
    Selection,
    TextEditorLineNumbersStyle,
    TextEditorRevealType
} from '@/vs/workbench/api/common/extHostTypes.js';

export class TextEditorDecorationType {
    private static readonly _Keys = new IdGenerator('TextEditorDecorationType');

    readonly value: vscode.TextEditorDecorationType;

    constructor(
        proxy: MainThreadTextEditorsShape,
        extension: IExtensionDescription,
        options: vscode.DecorationRenderOptions
    ) {
        const key = TextEditorDecorationType._Keys.nextId();
        proxy.$registerTextEditorDecorationType(
            extension.identifier,
            key,
            TypeConverters.DecorationRenderOptions.from(options)
        );
        this.value = Object.freeze({
            key,
            dispose() {
                proxy.$removeTextEditorDecorationType(key);
            }
        });
    }
}

export interface ITextEditOperation {
    range: vscode.Range;
    text: string | null;
    forceMoveMarkers: boolean;
}

export interface IEditData {
    documentVersionId: number;
    edits: ITextEditOperation[];
    setEndOfLine: EndOfLine | undefined;
    undoStopBefore: boolean;
    undoStopAfter: boolean;
}

class TextEditorEdit {
    private readonly _document: vscode.TextDocument;
    private readonly _documentVersionId: number;
    private readonly _undoStopBefore: boolean;
    private readonly _undoStopAfter: boolean;
    private _collectedEdits: ITextEditOperation[] = [];
    private _setEndOfLine: EndOfLine | undefined = undefined;
    private _finalized: boolean = false;

    constructor(document: vscode.TextDocument, options: { undoStopBefore: boolean; undoStopAfter: boolean }) {
        this._document = document;
        this._documentVersionId = document.version;
        this._undoStopBefore = options.undoStopBefore;
        this._undoStopAfter = options.undoStopAfter;
    }

    finalize(): IEditData {
        this._finalized = true;
        return {
            documentVersionId: this._documentVersionId,
            edits: this._collectedEdits,
            setEndOfLine: this._setEndOfLine,
            undoStopBefore: this._undoStopBefore,
            undoStopAfter: this._undoStopAfter
        };
    }

    private _throwIfFinalized() {
        if (this._finalized) {
            throw new Error('Edit is only valid while callback runs');
        }
    }

    replace(location: Position | Range | Selection, value: string): void {
        this._throwIfFinalized();
        let range: Range | null;

        if (location instanceof Position) {
            range = new Range(location, location);
        } else if (location instanceof Range) {
            range = location;
        } else {
            throw new Error('Unrecognized location');
        }

        this._pushEdit(range, value, false);
    }

    insert(location: Position, value: string): void {
        this._throwIfFinalized();
        this._pushEdit(new Range(location, location), value, true);
    }

    delete(location: Range | Selection): void {
        this._throwIfFinalized();
        let range: Range | null;

        if (location instanceof Range) {
            range = location;
        } else {
            throw new Error('Unrecognized location');
        }

        this._pushEdit(range, null, true);
    }

    private _pushEdit(range: Range, text: string | null, forceMoveMarkers: boolean): void {
        const validRange = this._document.validateRange(range);
        this._collectedEdits.push({ range: validRange, text: text, forceMoveMarkers: forceMoveMarkers });
    }

    setEndOfLine(endOfLine: EndOfLine): void {
        this._throwIfFinalized();
        if (endOfLine !== EndOfLine.LF && endOfLine !== EndOfLine.CRLF) {
            throw illegalArgument('endOfLine');
        }

        this._setEndOfLine = endOfLine;
    }
}

export class ExtHostTextEditorOptions {
    private _proxy: MainThreadTextEditorsShape;
    private _id: string;
    private _logService: ILogService;

    private _tabSize!: number;
    private _indentSize!: number;
    private _originalIndentSize!: number | 'tabSize';
    private _insertSpaces!: boolean;
    private _cursorStyle!: vscode.TextEditorCursorStyle;
    private _lineNumbers!: vscode.TextEditorLineNumbersStyle;

    readonly value: vscode.TextEditorOptions;

    constructor(
        proxy: MainThreadTextEditorsShape,
        id: string,
        source: IResolvedTextEditorConfiguration,
        logService: ILogService
    ) {
        this._proxy = proxy;
        this._id = id;
        this._accept(source);
        this._logService = logService;

        const createValue = (owner: this): typeof this.value => ({
            get tabSize(): number | string {
                return owner._tabSize;
            },
            set tabSize(value: number | string) {
                owner._setTabSize(value);
            },
            get indentSize(): number | string {
                return owner._indentSize;
            },
            set indentSize(value: number | string) {
                owner._setIndentSize(value);
            },
            get insertSpaces(): boolean | string {
                return owner._insertSpaces;
            },
            set insertSpaces(value: boolean | string) {
                owner._setInsertSpaces(value);
            },
            get cursorStyle(): TextEditorCursorStyle {
                return owner._cursorStyle;
            },
            set cursorStyle(value: TextEditorCursorStyle) {
                owner._setCursorStyle(value);
            },
            get lineNumbers(): TextEditorLineNumbersStyle {
                return owner._lineNumbers;
            },
            set lineNumbers(value: TextEditorLineNumbersStyle) {
                owner._setLineNumbers(value);
            }
        });
        this.value = createValue(this);
    }

    public _accept(source: IResolvedTextEditorConfiguration): void {
        this._tabSize = source.tabSize;
        this._indentSize = source.indentSize;
        this._originalIndentSize = source.originalIndentSize;
        this._insertSpaces = source.insertSpaces;
        this._cursorStyle = source.cursorStyle;
        this._lineNumbers = TypeConverters.TextEditorLineNumbersStyle.to(source.lineNumbers);
    }

    // --- internal: tabSize

    private _validateTabSize(value: number | string): number | 'auto' | null {
        if (value === 'auto') {
            return 'auto';
        }
        if (typeof value === 'number') {
            const r = Math.floor(value);
            return r > 0 ? r : null;
        }
        if (typeof value === 'string') {
            const r = parseInt(value, 10);
            if (isNaN(r)) {
                return null;
            }
            return r > 0 ? r : null;
        }
        return null;
    }

    private _setTabSize(value: number | string) {
        const tabSize = this._validateTabSize(value);
        if (tabSize === null) {
            // ignore invalid call
            return;
        }
        if (typeof tabSize === 'number') {
            if (this._tabSize === tabSize) {
                // nothing to do
                return;
            }
            // reflect the new tabSize value immediately
            this._tabSize = tabSize;
        }
        this._warnOnError('setTabSize', this._proxy.$trySetOptions(this._id, { tabSize: tabSize }));
    }

    // --- internal: indentSize

    private _validateIndentSize(value: number | string): number | 'tabSize' | null {
        if (value === 'tabSize') {
            return 'tabSize';
        }
        if (typeof value === 'number') {
            const r = Math.floor(value);
            return r > 0 ? r : null;
        }
        if (typeof value === 'string') {
            const r = parseInt(value, 10);
            if (isNaN(r)) {
                return null;
            }
            return r > 0 ? r : null;
        }
        return null;
    }

    private _setIndentSize(value: number | string) {
        const indentSize = this._validateIndentSize(value);
        if (indentSize === null) {
            // ignore invalid call
            return;
        }
        if (typeof indentSize === 'number') {
            if (this._originalIndentSize === indentSize) {
                // nothing to do
                return;
            }
            // reflect the new indentSize value immediately
            this._indentSize = indentSize;
            this._originalIndentSize = indentSize;
        }
        this._warnOnError('setIndentSize', this._proxy.$trySetOptions(this._id, { indentSize: indentSize }));
    }

    // --- internal: insert spaces

    private _validateInsertSpaces(value: boolean | string): boolean | 'auto' {
        if (value === 'auto') {
            return 'auto';
        }
        return value === 'false' ? false : Boolean(value);
    }

    private _setInsertSpaces(value: boolean | string) {
        const insertSpaces = this._validateInsertSpaces(value);
        if (typeof insertSpaces === 'boolean') {
            if (this._insertSpaces === insertSpaces) {
                // nothing to do
                return;
            }
            // reflect the new insertSpaces value immediately
            this._insertSpaces = insertSpaces;
        }
        this._warnOnError('setInsertSpaces', this._proxy.$trySetOptions(this._id, { insertSpaces: insertSpaces }));
    }

    // --- internal: cursor style

    private _setCursorStyle(value: vscode.TextEditorCursorStyle) {
        if (this._cursorStyle === value) {
            // nothing to do
            return;
        }
        this._cursorStyle = value;
        this._warnOnError('setCursorStyle', this._proxy.$trySetOptions(this._id, { cursorStyle: value }));
    }

    // --- internal: line number

    private _setLineNumbers(value: vscode.TextEditorLineNumbersStyle) {
        if (this._lineNumbers === value) {
            // nothing to do
            return;
        }
        this._lineNumbers = value;
        this._warnOnError(
            'setLineNumbers',
            this._proxy.$trySetOptions(this._id, { lineNumbers: TypeConverters.TextEditorLineNumbersStyle.from(value) })
        );
    }

    public assign(newOptions: vscode.TextEditorOptions) {
        const bulkConfigurationUpdate: ITextEditorConfigurationUpdate = {};
        let hasUpdate = false;

        if (typeof newOptions.tabSize !== 'undefined') {
            const tabSize = this._validateTabSize(newOptions.tabSize);
            if (tabSize === 'auto') {
                hasUpdate = true;
                bulkConfigurationUpdate.tabSize = tabSize;
            } else if (typeof tabSize === 'number' && this._tabSize !== tabSize) {
                // reflect the new tabSize value immediately
                this._tabSize = tabSize;
                hasUpdate = true;
                bulkConfigurationUpdate.tabSize = tabSize;
            }
        }

        if (typeof newOptions.indentSize !== 'undefined') {
            const indentSize = this._validateIndentSize(newOptions.indentSize);
            if (indentSize === 'tabSize') {
                hasUpdate = true;
                bulkConfigurationUpdate.indentSize = indentSize;
            } else if (typeof indentSize === 'number' && this._originalIndentSize !== indentSize) {
                // reflect the new indentSize value immediately
                this._indentSize = indentSize;
                this._originalIndentSize = indentSize;
                hasUpdate = true;
                bulkConfigurationUpdate.indentSize = indentSize;
            }
        }

        if (typeof newOptions.insertSpaces !== 'undefined') {
            const insertSpaces = this._validateInsertSpaces(newOptions.insertSpaces);
            if (insertSpaces === 'auto') {
                hasUpdate = true;
                bulkConfigurationUpdate.insertSpaces = insertSpaces;
            } else if (this._insertSpaces !== insertSpaces) {
                // reflect the new insertSpaces value immediately
                this._insertSpaces = insertSpaces;
                hasUpdate = true;
                bulkConfigurationUpdate.insertSpaces = insertSpaces;
            }
        }

        if (typeof newOptions.cursorStyle !== 'undefined') {
            if (this._cursorStyle !== newOptions.cursorStyle) {
                this._cursorStyle = newOptions.cursorStyle;
                hasUpdate = true;
                bulkConfigurationUpdate.cursorStyle = newOptions.cursorStyle;
            }
        }

        if (typeof newOptions.lineNumbers !== 'undefined') {
            if (this._lineNumbers !== newOptions.lineNumbers) {
                this._lineNumbers = newOptions.lineNumbers;
                hasUpdate = true;
                bulkConfigurationUpdate.lineNumbers = TypeConverters.TextEditorLineNumbersStyle.from(
                    newOptions.lineNumbers
                );
            }
        }

        if (hasUpdate) {
            this._warnOnError('setOptions', this._proxy.$trySetOptions(this._id, bulkConfigurationUpdate));
        }
    }

    private _warnOnError(action: string, promise: Promise<unknown>): void {
        promise.catch((err) => {
            this._logService.warn(`ExtHostTextEditorOptions '${action}' failed:'`);
            this._logService.warn(String(err));
        });
    }
}

export class ExtHostTextEditor {
    private _selections: Selection[];
    private _options: ExtHostTextEditorOptions;
    private _visibleRanges: Range[];
    private _viewColumn: vscode.ViewColumn | undefined;
    private _disposed: boolean = false;
    private _hasDecorationsForKey = new Set<string>();
    private _diffInformation: vscode.TextEditorDiffInformation[] | undefined;

    readonly value: vscode.TextEditor;

    constructor(
        readonly id: string,
        private readonly _proxy: MainThreadTextEditorsShape,
        private readonly _logService: ILogService,
        document: Lazy<vscode.TextDocument>,
        selections: Selection[],
        options: IResolvedTextEditorConfiguration,
        visibleRanges: Range[],
        viewColumn: vscode.ViewColumn | undefined
    ) {
        this._selections = selections;
        this._options = new ExtHostTextEditorOptions(this._proxy, this.id, options, _logService);
        this._visibleRanges = visibleRanges;
        this._viewColumn = viewColumn;

        const createValue = (owner: this): typeof this.value => ({
            get document(): vscode.TextDocument {
                return document.value;
            },
            set document(_value: vscode.TextEditor['document']) {
                throw new ReadonlyError('document');
            },
            // --- selection
            get selection(): Selection {
                return owner._selections && owner._selections[0];
            },
            set selection(value: Selection) {
                if (!(value instanceof Selection)) {
                    throw illegalArgument('selection');
                }
                owner._selections = [value];
                owner._trySetSelection()?.catch(onUnexpectedError);
            },
            get selections(): Selection[] {
                return owner._selections;
            },
            set selections(value: Selection[]) {
                if (!Array.isArray(value) || value.some((a) => !(a instanceof Selection))) {
                    throw illegalArgument('selections');
                }
                if (value.length === 0) {
                    value = [new Selection(0, 0, 0, 0)];
                }
                owner._selections = value;
                owner._trySetSelection()?.catch(onUnexpectedError);
            },
            // --- visible ranges
            get visibleRanges(): Range[] {
                return owner._visibleRanges;
            },
            set visibleRanges(_value: Range[]) {
                throw new ReadonlyError('visibleRanges');
            },
            get diffInformation() {
                return owner._diffInformation;
            },
            // --- options
            get options(): vscode.TextEditorOptions {
                return owner._options.value;
            },
            set options(value: vscode.TextEditorOptions) {
                if (!owner._disposed) {
                    owner._options.assign(value);
                }
            },
            // --- view column
            get viewColumn(): vscode.ViewColumn | undefined {
                return owner._viewColumn;
            },
            set viewColumn(_value: vscode.TextEditor['viewColumn']) {
                throw new ReadonlyError('viewColumn');
            },
            // --- edit
            edit(
                callback: (edit: TextEditorEdit) => void,
                options: { undoStopBefore: boolean; undoStopAfter: boolean } = {
                    undoStopBefore: true,
                    undoStopAfter: true
                }
            ): Promise<boolean> {
                if (owner._disposed) {
                    return Promise.reject(new Error('TextEditor#edit not possible on closed editors'));
                }
                const edit = new TextEditorEdit(document.value, options);
                callback(edit);
                return owner._applyEdit(edit);
            },
            setDecorations(
                decorationType: vscode.TextEditorDecorationType,
                ranges: Range[] | vscode.DecorationOptions[]
            ): void {
                const willBeEmpty = ranges.length === 0;
                if (willBeEmpty && !owner._hasDecorationsForKey.has(decorationType.key)) {
                    // avoid no-op call to the renderer
                    return;
                }
                if (willBeEmpty) {
                    owner._hasDecorationsForKey.delete(decorationType.key);
                } else {
                    owner._hasDecorationsForKey.add(decorationType.key);
                }
                owner
                    ._runOnProxy(() => {
                        if (TypeConverters.isDecorationOptionsArr(ranges)) {
                            return _proxy.$trySetDecorations(
                                id,
                                decorationType.key,
                                TypeConverters.fromRangeOrRangeWithMessage(ranges)
                            );
                        } else {
                            const _ranges: number[] = new Array<number>(4 * ranges.length);
                            for (let i = 0, len = ranges.length; i < len; i++) {
                                const range = ranges[i];
                                _ranges[4 * i] = range.start.line + 1;
                                _ranges[4 * i + 1] = range.start.character + 1;
                                _ranges[4 * i + 2] = range.end.line + 1;
                                _ranges[4 * i + 3] = range.end.character + 1;
                            }
                            return _proxy.$trySetDecorationsFast(id, decorationType.key, _ranges);
                        }
                    })
                    ?.catch(onUnexpectedError);
            },
            revealRange(range: Range, revealType: vscode.TextEditorRevealType): void {
                owner
                    ._runOnProxy(() =>
                        _proxy.$tryRevealRange(
                            id,
                            TypeConverters.Range.from(range),
                            revealType || TextEditorRevealType.Default
                        )
                    )
                    ?.catch(onUnexpectedError);
            },
            show(column: vscode.ViewColumn) {
                _proxy.$tryShowEditor(id, TypeConverters.ViewColumn.from(column))?.catch(onUnexpectedError);
            },
            hide() {
                _proxy.$tryHideEditor(id)?.catch(onUnexpectedError);
            },
            [Symbol.for('debug.description')]() {
                return `TextEditor(${this.document.uri.toString()})`;
            }
        });
        this.value = Object.freeze(createValue(this));
    }

    dispose() {
        ok(!this._disposed);
        this._disposed = true;
    }

    // --- incoming: extension host MUST accept what the renderer says

    _acceptOptions(options: IResolvedTextEditorConfiguration): void {
        ok(!this._disposed);
        this._options._accept(options);
    }

    _acceptVisibleRanges(value: Range[]): void {
        ok(!this._disposed);
        this._visibleRanges = value;
    }

    _acceptViewColumn(value: vscode.ViewColumn) {
        ok(!this._disposed);
        this._viewColumn = value;
    }

    _acceptSelections(selections: Selection[]): void {
        ok(!this._disposed);
        this._selections = selections;
    }

    _acceptDiffInformation(diffInformation: vscode.TextEditorDiffInformation[] | undefined): void {
        ok(!this._disposed);
        this._diffInformation = diffInformation;
    }

    private async _trySetSelection(): Promise<vscode.TextEditor | null | undefined> {
        const selection = this._selections.map(TypeConverters.Selection.from);
        await this._runOnProxy(() => this._proxy.$trySetSelections(this.id, selection));
        return this.value;
    }

    private _applyEdit(editBuilder: TextEditorEdit): Promise<boolean> {
        const editData = editBuilder.finalize();

        // return when there is nothing to do
        if (editData.edits.length === 0 && !editData.setEndOfLine) {
            return Promise.resolve(true);
        }

        // check that the edits are not overlapping (i.e. illegal)
        const editRanges = editData.edits.map((edit) => edit.range);

        // sort ascending (by end and then by start)
        editRanges.sort((a, b) => {
            if (a.end.line === b.end.line) {
                if (a.end.character === b.end.character) {
                    if (a.start.line === b.start.line) {
                        return a.start.character - b.start.character;
                    }
                    return a.start.line - b.start.line;
                }
                return a.end.character - b.end.character;
            }
            return a.end.line - b.end.line;
        });

        // check that no edits are overlapping
        for (let i = 0, count = editRanges.length - 1; i < count; i++) {
            const rangeEnd = editRanges[i].end;
            const nextRangeStart = editRanges[i + 1].start;

            if (nextRangeStart.isBefore(rangeEnd)) {
                // overlapping ranges
                return Promise.reject(new Error('Overlapping ranges are not allowed!'));
            }
        }

        // prepare data for serialization
        const edits = editData.edits.map((edit): ISingleEditOperation => {
            return {
                range: TypeConverters.Range.from(edit.range),
                text: edit.text,
                forceMoveMarkers: edit.forceMoveMarkers
            };
        });

        return this._proxy.$tryApplyEdits(this.id, editData.documentVersionId, edits, {
            setEndOfLine:
                typeof editData.setEndOfLine === 'number'
                    ? TypeConverters.EndOfLine.from(editData.setEndOfLine)
                    : undefined,
            undoStopBefore: editData.undoStopBefore,
            undoStopAfter: editData.undoStopAfter
        });
    }
    private _runOnProxy(callback: () => Promise<unknown>): Promise<ExtHostTextEditor | undefined | null> {
        if (this._disposed) {
            this._logService.warn('TextEditor is closed/disposed');
            return Promise.resolve(undefined);
        }

        return callback().then(
            () => this,
            (err) => {
                if (!(err instanceof Error && err.name === 'DISPOSED')) {
                    this._logService.warn(String(err));
                }
                return null;
            }
        );
    }
}

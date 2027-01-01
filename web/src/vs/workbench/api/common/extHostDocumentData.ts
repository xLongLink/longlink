/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { equals } from '@vswork/core/common/arrays.js';
import { ok } from '@vswork/core/common/assert.js';
import { Schemas } from '@vswork/core/common/network.js';
import { regExpLeadsToEndlessLoop } from '@vswork/core/common/strings.js';
import { URI, UriComponents } from '@vswork/core/common/uri.js';
import { ensureValidWordDefinition, getWordAtText } from '@vswork/editor/common/core/wordHelper.js';
import { MirrorTextModel } from '@vswork/editor/common/model/mirrorTextModel.js';
import type * as vscode from 'vscode';

import { Position } from '@/vs/workbench/api/common/extHostTypes/position.js';
import { Range } from '@/vs/workbench/api/common/extHostTypes/range.js';
import { EndOfLine } from '@/vs/workbench/api/common/extHostTypes/textEdit.js';

const _languageId2WordDefinition = new Map<string, RegExp>();
export function setWordDefinitionFor(languageId: string, wordDefinition: RegExp | undefined): void {
    if (!wordDefinition) {
        _languageId2WordDefinition.delete(languageId);
    } else {
        _languageId2WordDefinition.set(languageId, wordDefinition);
    }
}

function getWordDefinitionFor(languageId: string): RegExp | undefined {
    return _languageId2WordDefinition.get(languageId);
}

export interface IExtHostDocumentSaveDelegate {
    $trySaveDocument(uri: UriComponents): Promise<boolean>;
}

export class ExtHostDocumentData extends MirrorTextModel {
    private _document?: vscode.TextDocument;
    private _isDisposed: boolean = false;

    constructor(
        private readonly _proxy: IExtHostDocumentSaveDelegate,
        uri: URI,
        lines: string[],
        eol: string,
        versionId: number,
        private _languageId: string,
        private _isDirty: boolean,
        private _encoding: string,
        private readonly _strictInstanceofChecks = true, // used for code reuse
        private _isReadonly: boolean = false
    ) {
        super(uri, lines, eol, versionId);
    }

    override dispose(): void {
        // we don't really dispose documents but let
        // extensions still read from them. some
        // operations, live saving, will now error tho
        ok(!this._isDisposed);
        this._isDisposed = true;
        this._isDirty = false;
    }

    equalLines(lines: readonly string[]): boolean {
        return equals(this._lines, lines);
    }

    get document(): vscode.TextDocument {
        if (!this._document) {
            const createDocument = (owner: this): vscode.TextDocument => ({
                get uri() {
                    return owner._uri;
                },
                get fileName() {
                    return owner._uri.fsPath;
                },
                get isUntitled() {
                    return owner._uri.scheme === Schemas.untitled;
                },
                get languageId() {
                    return owner._languageId;
                },
                get version() {
                    return owner._versionId;
                },
                get isClosed() {
                    return owner._isDisposed;
                },
                get isDirty() {
                    return owner._isDirty;
                },
                get isReadonly() {
                    return owner._isReadonly;
                },
                get encoding() {
                    return owner._encoding;
                },
                save() {
                    return owner._save();
                },
                getText(range?) {
                    return range ? owner._getTextInRange(range) : owner.getText();
                },
                get eol() {
                    return owner._eol === '\n' ? EndOfLine.LF : EndOfLine.CRLF;
                },
                get lineCount() {
                    return owner._lines.length;
                },
                lineAt(lineOrPos: number | vscode.Position) {
                    return owner._lineAt(lineOrPos);
                },
                offsetAt(pos) {
                    return owner._offsetAt(pos);
                },
                positionAt(offset) {
                    return owner._positionAt(offset);
                },
                validateRange(ran) {
                    return owner._validateRange(ran);
                },
                validatePosition(pos) {
                    return owner._validatePosition(pos);
                },
                getWordRangeAtPosition(pos, regexp?) {
                    return owner._getWordRangeAtPosition(pos, regexp);
                },
                [Symbol.for('debug.description')]() {
                    return `TextDocument(${owner._uri.toString()})`;
                }
            });
            this._document = createDocument(this);
        }
        return Object.freeze(this._document);
    }

    _acceptLanguageId(newLanguageId: string): void {
        ok(!this._isDisposed);
        this._languageId = newLanguageId;
    }

    _acceptIsDirty(isDirty: boolean): void {
        ok(!this._isDisposed);
        this._isDirty = isDirty;
    }

    _acceptIsReadonly(isReadonly: boolean): void {
        ok(!this._isDisposed);
        this._isReadonly = isReadonly;
    }

    _acceptEncoding(encoding: string): void {
        ok(!this._isDisposed);
        this._encoding = encoding;
    }

    private _save(): Promise<boolean> {
        if (this._isDisposed) {
            return Promise.reject(new Error('Document has been closed'));
        }
        return this._proxy.$trySaveDocument(this._uri);
    }

    private _getTextInRange(_range: vscode.Range): string {
        const range = this._validateRange(_range);

        if (range.isEmpty) {
            return '';
        }

        if (range.isSingleLine) {
            return this._lines[range.start.line].substring(range.start.character, range.end.character);
        }

        const lineEnding = this._eol;
        const startLineIndex = range.start.line;
        const endLineIndex = range.end.line;
        const resultLines: string[] = [];

        resultLines.push(this._lines[startLineIndex].substring(range.start.character));
        for (let i = startLineIndex + 1; i < endLineIndex; i++) {
            resultLines.push(this._lines[i]);
        }
        resultLines.push(this._lines[endLineIndex].substring(0, range.end.character));

        return resultLines.join(lineEnding);
    }

    private _lineAt(lineOrPosition: number | vscode.Position): vscode.TextLine {
        let line: number | undefined;
        if (lineOrPosition instanceof Position) {
            line = lineOrPosition.line;
        } else if (typeof lineOrPosition === 'number') {
            line = lineOrPosition;
        } else if (!this._strictInstanceofChecks && Position.isPosition(lineOrPosition)) {
            line = lineOrPosition.line;
        }

        if (typeof line !== 'number' || line < 0 || line >= this._lines.length || Math.floor(line) !== line) {
            throw new Error('Illegal value for `line`');
        }

        return new ExtHostDocumentLine(line, this._lines[line], line === this._lines.length - 1);
    }

    private _offsetAt(position: vscode.Position): number {
        position = this._validatePosition(position);
        this._ensureLineStarts();
        return this._lineStarts!.getPrefixSum(position.line - 1) + position.character;
    }

    private _positionAt(offset: number): vscode.Position {
        offset = Math.floor(offset);
        offset = Math.max(0, offset);

        this._ensureLineStarts();
        const out = this._lineStarts!.getIndexOf(offset);

        const lineLength = this._lines[out.index].length;

        // Ensure we return a valid position
        return new Position(out.index, Math.min(out.remainder, lineLength));
    }

    // ---- range math

    private _validateRange(range: vscode.Range): vscode.Range {
        if (this._strictInstanceofChecks) {
            if (!(range instanceof Range)) {
                throw new Error('Invalid argument');
            }
        } else {
            if (!Range.isRange(range)) {
                throw new Error('Invalid argument');
            }
        }

        const start = this._validatePosition(range.start);
        const end = this._validatePosition(range.end);

        if (start === range.start && end === range.end) {
            return range;
        }
        return new Range(start.line, start.character, end.line, end.character);
    }

    private _validatePosition(position: vscode.Position): vscode.Position {
        if (this._strictInstanceofChecks) {
            if (!(position instanceof Position)) {
                throw new Error('Invalid argument');
            }
        } else {
            if (!Position.isPosition(position)) {
                throw new Error('Invalid argument');
            }
        }

        if (this._lines.length === 0) {
            return position.with(0, 0);
        }

        let { line, character } = position;
        let hasChanged = false;

        if (line < 0) {
            line = 0;
            character = 0;
            hasChanged = true;
        } else if (line >= this._lines.length) {
            line = this._lines.length - 1;
            character = this._lines[line].length;
            hasChanged = true;
        } else {
            const maxCharacter = this._lines[line].length;
            if (character < 0) {
                character = 0;
                hasChanged = true;
            } else if (character > maxCharacter) {
                character = maxCharacter;
                hasChanged = true;
            }
        }

        if (!hasChanged) {
            return position;
        }
        return new Position(line, character);
    }

    private _getWordRangeAtPosition(_position: vscode.Position, regexp?: RegExp): vscode.Range | undefined {
        const position = this._validatePosition(_position);

        if (!regexp) {
            // use default when custom-regexp isn't provided
            regexp = getWordDefinitionFor(this._languageId);
        } else if (regExpLeadsToEndlessLoop(regexp)) {
            // use default when custom-regexp is bad
            throw new Error(
                `[getWordRangeAtPosition]: ignoring custom regexp '${regexp.source}' because it matches the empty string.`
            );
        }

        const wordAtText = getWordAtText(
            position.character + 1,
            ensureValidWordDefinition(regexp),
            this._lines[position.line],
            0
        );

        if (wordAtText) {
            return new Range(position.line, wordAtText.startColumn - 1, position.line, wordAtText.endColumn - 1);
        }
        return undefined;
    }
}

export class ExtHostDocumentLine implements vscode.TextLine {
    private readonly _line: number;
    private readonly _text: string;
    private readonly _isLastLine: boolean;

    constructor(line: number, text: string, isLastLine: boolean) {
        this._line = line;
        this._text = text;
        this._isLastLine = isLastLine;
    }

    public get lineNumber(): number {
        return this._line;
    }

    public get text(): string {
        return this._text;
    }

    public get range(): Range {
        return new Range(this._line, 0, this._line, this._text.length);
    }

    public get rangeIncludingLineBreak(): Range {
        if (this._isLastLine) {
            return this.range;
        }
        return new Range(this._line, 0, this._line + 1, 0);
    }

    public get firstNonWhitespaceCharacterIndex(): number {
        //TODO@api, rename to 'leadingWhitespaceLength'
        return /^(\s*)/.exec(this._text)![1].length;
    }

    public get isEmptyOrWhitespace(): boolean {
        return this.firstNonWhitespaceCharacterIndex === this._text.length;
    }
}

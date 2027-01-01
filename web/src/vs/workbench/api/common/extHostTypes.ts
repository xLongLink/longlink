/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asArray } from '@/vs/base/common/arrays.js';
import { asPromise } from '@/vs/base/common/async.js';
import { illegalArgument } from '@/vs/base/common/errors.js';
import { IRelativePattern } from '@/vs/base/common/glob.js';
import { nextCharLength } from '@/vs/base/common/strings.js';
import { isNumber, isObject, isString, isStringArray } from '@/vs/base/common/types.js';
import { URI } from '@/vs/base/common/uri.js';
import { TextEditorSelectionSource } from '@/vs/platform/editor/common/editor.js';
import { ExtensionIdentifier, IExtensionDescription } from '@/vs/platform/extensions/common/extensions.js';
import { FileSystemProviderErrorCode, markAsFileSystemProviderError } from '@/vs/platform/files/common/files.js';
import { RemoteAuthorityResolverErrorCode } from '@/vs/platform/remote/common/remoteAuthorityResolver.js';
import type * as vscode from 'vscode';

import { IRelativePatternDto } from '@/vs/workbench/api/common/extHost.protocol.js';
import { CodeActionKind } from '@/vs/workbench/api/common/extHostTypes/codeActionKind.js';
import { Diagnostic } from '@/vs/workbench/api/common/extHostTypes/diagnostic.js';
import { es5ClassCompat } from '@/vs/workbench/api/common/extHostTypes/es5ClassCompat.js';
import { Location } from '@/vs/workbench/api/common/extHostTypes/location.js';
import { MarkdownString } from '@/vs/workbench/api/common/extHostTypes/markdownString.js';
import { Position } from '@/vs/workbench/api/common/extHostTypes/position.js';
import { Range } from '@/vs/workbench/api/common/extHostTypes/range.js';
import { SymbolKind, SymbolTag } from '@/vs/workbench/api/common/extHostTypes/symbolInformation.js';
import { TextEdit } from '@/vs/workbench/api/common/extHostTypes/textEdit.js';
import { WorkspaceEdit } from '@/vs/workbench/api/common/extHostTypes/workspaceEdit.js';

export { CodeActionKind } from '@/vs/workbench/api/common/extHostTypes/codeActionKind.js';
export { ViewColumn } from '@/vs/platform/editor/common/editor.js';
export {
    Diagnostic,
    DiagnosticRelatedInformation,
    DiagnosticSeverity,
    DiagnosticTag
} from '@/vs/workbench/api/common/extHostTypes/diagnostic.js';
export { Location } from '@/vs/workbench/api/common/extHostTypes/location.js';
export { MarkdownString } from '@/vs/workbench/api/common/extHostTypes/markdownString.js';
export {
    NotebookCellData,
    NotebookCellKind,
    NotebookCellOutput,
    NotebookCellOutputItem,
    NotebookData,
    NotebookEdit,
    NotebookRange
} from '@/vs/workbench/api/common/extHostTypes/notebooks.js';
export { Position } from '@/vs/workbench/api/common/extHostTypes/position.js';
export { Range } from '@/vs/workbench/api/common/extHostTypes/range.js';
export { Selection } from '@/vs/workbench/api/common/extHostTypes/selection.js';
export { SymbolInformation, SymbolKind, SymbolTag } from '@/vs/workbench/api/common/extHostTypes/symbolInformation.js';
export { EndOfLine, TextEdit } from '@/vs/workbench/api/common/extHostTypes/textEdit.js';
export { FileEditType, WorkspaceEdit } from '@/vs/workbench/api/common/extHostTypes/workspaceEdit.js';

export enum TerminalOutputAnchor {
    Top = 0,
    Bottom = 1
}

export enum TerminalQuickFixType {
    TerminalCommand = 0,
    Opener = 1,
    Command = 3
}

@es5ClassCompat
export class Disposable {
    static from(...inDisposables: { dispose(): unknown }[]): Disposable {
        let disposables: ReadonlyArray<{ dispose(): unknown }> | undefined = inDisposables;
        return new Disposable(function () {
            if (disposables) {
                for (const disposable of disposables) {
                    if (disposable && typeof disposable.dispose === 'function') {
                        disposable.dispose();
                    }
                }
                disposables = undefined;
            }
        });
    }

    #callOnDispose?: () => unknown;

    constructor(callOnDispose: () => unknown) {
        this.#callOnDispose = callOnDispose;
    }

    dispose(): void {
        if (typeof this.#callOnDispose === 'function') {
            this.#callOnDispose();
            this.#callOnDispose = undefined;
        }
    }
}

const validateConnectionToken = (connectionToken: string) => {
    if (
        typeof connectionToken !== 'string' ||
        connectionToken.length === 0 ||
        !/^[0-9A-Za-z_-]+$/.test(connectionToken)
    ) {
        throw illegalArgument('connectionToken');
    }
};

export class ResolvedAuthority {
    public static isResolvedAuthority(resolvedAuthority: unknown): resolvedAuthority is ResolvedAuthority {
        return (
            resolvedAuthority !== null &&
            typeof resolvedAuthority === 'object' &&
            'host' in resolvedAuthority &&
            'port' in resolvedAuthority &&
            typeof resolvedAuthority.host === 'string' &&
            typeof resolvedAuthority.port === 'number' &&
            (!('connectionToken' in resolvedAuthority) ||
                resolvedAuthority.connectionToken === undefined ||
                typeof resolvedAuthority.connectionToken === 'string')
        );
    }

    readonly host: string;
    readonly port: number;
    readonly connectionToken: string | undefined;

    constructor(host: string, port: number, connectionToken?: string) {
        if (typeof host !== 'string' || host.length === 0) {
            throw illegalArgument('host');
        }
        if (typeof port !== 'number' || port === 0 || Math.round(port) !== port) {
            throw illegalArgument('port');
        }
        if (typeof connectionToken !== 'undefined') {
            validateConnectionToken(connectionToken);
        }
        this.host = host;
        this.port = Math.round(port);
        this.connectionToken = connectionToken;
    }
}

export class ManagedResolvedAuthority {
    public static isManagedResolvedAuthority(
        resolvedAuthority: unknown
    ): resolvedAuthority is ManagedResolvedAuthority {
        return (
            resolvedAuthority !== null &&
            typeof resolvedAuthority === 'object' &&
            'makeConnection' in resolvedAuthority &&
            typeof resolvedAuthority.makeConnection === 'function' &&
            (!('connectionToken' in resolvedAuthority) ||
                resolvedAuthority.connectionToken === undefined ||
                typeof resolvedAuthority.connectionToken === 'string')
        );
    }

    constructor(
        public readonly makeConnection: () => PromiseLike<vscode.ManagedMessagePassing>,
        public readonly connectionToken?: string
    ) {
        if (typeof connectionToken !== 'undefined') {
            validateConnectionToken(connectionToken);
        }
    }
}

export class RemoteAuthorityResolverError extends Error {
    static NotAvailable(message?: string, handled?: boolean): RemoteAuthorityResolverError {
        return new RemoteAuthorityResolverError(message, RemoteAuthorityResolverErrorCode.NotAvailable, handled);
    }

    static TemporarilyNotAvailable(message?: string): RemoteAuthorityResolverError {
        return new RemoteAuthorityResolverError(message, RemoteAuthorityResolverErrorCode.TemporarilyNotAvailable);
    }

    public readonly _message: string | undefined;
    public readonly _code: RemoteAuthorityResolverErrorCode;
    public readonly _detail: unknown;

    constructor(
        message?: string,
        code: RemoteAuthorityResolverErrorCode = RemoteAuthorityResolverErrorCode.Unknown,
        detail?: unknown
    ) {
        super(message);

        this._message = message;
        this._code = code;
        this._detail = detail;

        // workaround when extending builtin objects and when compiling to ES5, see:
        // https://github.com/microsoft/TypeScript-wiki/blob/master/Breaking-Changes.md#extending-built-ins-like-error-array-and-map-may-no-longer-work
        Object.setPrototypeOf(this, RemoteAuthorityResolverError.prototype);
    }
}

export enum EnvironmentVariableMutatorType {
    Replace = 1,
    Append = 2,
    Prepend = 3
}

@es5ClassCompat
export class Hover {
    public contents: (vscode.MarkdownString | vscode.MarkedString)[];
    public range: Range | undefined;

    constructor(
        contents: vscode.MarkdownString | vscode.MarkedString | (vscode.MarkdownString | vscode.MarkedString)[],
        range?: Range
    ) {
        if (!contents) {
            throw new Error('Illegal argument, contents must be defined');
        }
        if (Array.isArray(contents)) {
            this.contents = contents;
        } else {
            this.contents = [contents];
        }
        this.range = range;
    }
}

@es5ClassCompat
export class VerboseHover extends Hover {
    public canIncreaseVerbosity: boolean | undefined;
    public canDecreaseVerbosity: boolean | undefined;

    constructor(
        contents: vscode.MarkdownString | vscode.MarkedString | (vscode.MarkdownString | vscode.MarkedString)[],
        range?: Range,
        canIncreaseVerbosity?: boolean,
        canDecreaseVerbosity?: boolean
    ) {
        super(contents, range);
        this.canIncreaseVerbosity = canIncreaseVerbosity;
        this.canDecreaseVerbosity = canDecreaseVerbosity;
    }
}

export enum HoverVerbosityAction {
    Increase = 0,
    Decrease = 1
}

export enum DocumentHighlightKind {
    Text = 0,
    Read = 1,
    Write = 2
}

@es5ClassCompat
export class DocumentHighlight {
    range: Range;
    kind: DocumentHighlightKind;

    constructor(range: Range, kind: DocumentHighlightKind = DocumentHighlightKind.Text) {
        this.range = range;
        this.kind = kind;
    }

    toJSON() {
        return { range: this.range, kind: DocumentHighlightKind[this.kind] };
    }
}

@es5ClassCompat
export class MultiDocumentHighlight {
    uri: URI;
    highlights: DocumentHighlight[];

    constructor(uri: URI, highlights: DocumentHighlight[]) {
        this.uri = uri;
        this.highlights = highlights;
    }

    toJSON() {
        return { uri: this.uri, highlights: this.highlights.map((h) => h.toJSON()) };
    }
}

@es5ClassCompat
export class DocumentSymbol {
    static validate(this: void, candidate: DocumentSymbol): void {
        if (!candidate.name) {
            throw new Error('name must not be falsy');
        }
        if (!candidate.range.contains(candidate.selectionRange)) {
            throw new Error('selectionRange must be contained in fullRange');
        }
        candidate.children?.forEach(DocumentSymbol.validate);
    }

    name: string;
    detail: string;
    kind: SymbolKind;
    tags?: SymbolTag[];
    range: Range;
    selectionRange: Range;
    children: DocumentSymbol[];

    constructor(name: string, detail: string, kind: SymbolKind, range: Range, selectionRange: Range) {
        this.name = name;
        this.detail = detail;
        this.kind = kind;
        this.range = range;
        this.selectionRange = selectionRange;
        this.children = [];

        DocumentSymbol.validate(this);
    }
}

export enum StructuralDiffClassification {
    Declaration = 1,
    Header = 2,
    Implementation = 3,
    Dependency = 4,
    Other = 5
}

export enum StructuralDiffTag {
    Test = 1
}

export enum CodeActionTriggerKind {
    Invoke = 1,
    Automatic = 2
}

@es5ClassCompat
export class CodeAction {
    title: string;

    command?: vscode.Command;

    edit?: WorkspaceEdit;

    diagnostics?: Diagnostic[];

    kind?: CodeActionKind;

    isPreferred?: boolean;

    constructor(title: string, kind?: CodeActionKind) {
        this.title = title;
        this.kind = kind;
    }
}

@es5ClassCompat
export class SelectionRange {
    range: Range;
    parent?: SelectionRange;

    constructor(range: Range, parent?: SelectionRange) {
        this.range = range;
        this.parent = parent;

        if (parent && !parent.range.contains(this.range)) {
            throw new Error('Invalid argument: parent must contain this range');
        }
    }
}

export class CallHierarchyItem {
    _sessionId?: string;
    _itemId?: string;

    kind: SymbolKind;
    tags?: SymbolTag[];
    name: string;
    detail?: string;
    uri: URI;
    range: Range;
    selectionRange: Range;

    constructor(kind: SymbolKind, name: string, detail: string, uri: URI, range: Range, selectionRange: Range) {
        this.kind = kind;
        this.name = name;
        this.detail = detail;
        this.uri = uri;
        this.range = range;
        this.selectionRange = selectionRange;
    }
}

export class CallHierarchyIncomingCall {
    from: vscode.CallHierarchyItem;
    fromRanges: vscode.Range[];

    constructor(item: vscode.CallHierarchyItem, fromRanges: vscode.Range[]) {
        this.fromRanges = fromRanges;
        this.from = item;
    }
}
export class CallHierarchyOutgoingCall {
    to: vscode.CallHierarchyItem;
    fromRanges: vscode.Range[];

    constructor(item: vscode.CallHierarchyItem, fromRanges: vscode.Range[]) {
        this.fromRanges = fromRanges;
        this.to = item;
    }
}

export enum LanguageStatusSeverity {
    Information = 0,
    Warning = 1,
    Error = 2
}

@es5ClassCompat
export class CodeLens {
    range: Range;

    command: vscode.Command | undefined;

    constructor(range: Range, command?: vscode.Command) {
        this.range = range;
        this.command = command;
    }

    get isResolved(): boolean {
        return !!this.command;
    }
}

@es5ClassCompat
export class ParameterInformation {
    label: string | [number, number];
    documentation?: string | vscode.MarkdownString;

    constructor(label: string | [number, number], documentation?: string | vscode.MarkdownString) {
        this.label = label;
        this.documentation = documentation;
    }
}

@es5ClassCompat
export class SignatureInformation {
    label: string;
    documentation?: string | vscode.MarkdownString;
    parameters: ParameterInformation[];
    activeParameter?: number;

    constructor(label: string, documentation?: string | vscode.MarkdownString) {
        this.label = label;
        this.documentation = documentation;
        this.parameters = [];
    }
}

@es5ClassCompat
export class SignatureHelp {
    signatures: SignatureInformation[];
    activeSignature: number = 0;
    activeParameter: number = 0;

    constructor() {
        this.signatures = [];
    }
}

export enum SignatureHelpTriggerKind {
    Invoke = 1,
    TriggerCharacter = 2,
    ContentChange = 3
}

export enum InlayHintKind {
    Type = 1,
    Parameter = 2
}

@es5ClassCompat
export class InlayHintLabelPart {
    value: string;
    tooltip?: string | vscode.MarkdownString;
    location?: Location;
    command?: vscode.Command;

    constructor(value: string) {
        this.value = value;
    }
}

@es5ClassCompat
export class InlayHint implements vscode.InlayHint {
    label: string | InlayHintLabelPart[];
    tooltip?: string | vscode.MarkdownString;
    position: Position;
    textEdits?: TextEdit[];
    kind?: vscode.InlayHintKind;
    paddingLeft?: boolean;
    paddingRight?: boolean;

    constructor(position: Position, label: string | InlayHintLabelPart[], kind?: vscode.InlayHintKind) {
        this.position = position;
        this.label = label;
        this.kind = kind;
    }
}

export enum CompletionTriggerKind {
    Invoke = 0,
    TriggerCharacter = 1,
    TriggerForIncompleteCompletions = 2
}

export interface CompletionContext {
    readonly triggerKind: CompletionTriggerKind;
    readonly triggerCharacter: string | undefined;
}

export enum CompletionItemKind {
    Text = 0,
    Method = 1,
    Function = 2,
    Constructor = 3,
    Field = 4,
    Variable = 5,
    Class = 6,
    Interface = 7,
    Module = 8,
    Property = 9,
    Unit = 10,
    Value = 11,
    Enum = 12,
    Keyword = 13,
    Color = 15,
    File = 16,
    Reference = 17,
    Folder = 18,
    EnumMember = 19,
    Constant = 20,
    Struct = 21,
    Event = 22,
    Operator = 23,
    TypeParameter = 24,
    User = 25,
    Issue = 26
}

export enum CompletionItemTag {
    Deprecated = 1
}

export interface CompletionItemLabel {
    label: string;
    detail?: string;
    description?: string;
}

@es5ClassCompat
export class CompletionItem implements vscode.CompletionItem {
    label: string | CompletionItemLabel;
    kind?: CompletionItemKind;
    tags?: CompletionItemTag[];
    detail?: string;
    documentation?: string | vscode.MarkdownString;
    sortText?: string;
    filterText?: string;
    preselect?: boolean;
    insertText?: string;
    keepWhitespace?: boolean;
    range?: Range | { inserting: Range; replacing: Range };
    commitCharacters?: string[];
    textEdit?: TextEdit;
    additionalTextEdits?: TextEdit[];
    command?: vscode.Command;

    constructor(label: string | CompletionItemLabel, kind?: CompletionItemKind) {
        this.label = label;
        this.kind = kind;
    }

    toJSON() {
        return {
            label: this.label,
            kind: this.kind && CompletionItemKind[this.kind],
            detail: this.detail,
            documentation: this.documentation,
            sortText: this.sortText,
            filterText: this.filterText,
            preselect: this.preselect,
            insertText: this.insertText,
            textEdit: this.textEdit
        };
    }
}

@es5ClassCompat
export class CompletionList {
    isIncomplete?: boolean;
    items: vscode.CompletionItem[];

    constructor(items: vscode.CompletionItem[] = [], isIncomplete: boolean = false) {
        this.items = items;
        this.isIncomplete = isIncomplete;
    }
}

@es5ClassCompat
export class InlineSuggestion implements vscode.InlineCompletionItem {
    filterText?: string;
    insertText: string;
    range?: Range;
    command?: vscode.Command;

    constructor(insertText: string, range?: Range, command?: vscode.Command) {
        this.insertText = insertText;
        this.range = range;
        this.command = command;
    }
}

@es5ClassCompat
export class InlineSuggestionList implements vscode.InlineCompletionList {
    items: vscode.InlineCompletionItem[];

    commands: (vscode.Command | { command: vscode.Command; icon: vscode.ThemeIcon })[] | undefined = undefined;

    suppressSuggestions: boolean | undefined = undefined;

    constructor(items: vscode.InlineCompletionItem[]) {
        this.items = items;
    }
}

export interface PartialAcceptInfo {
    kind: PartialAcceptTriggerKind;
    acceptedLength: number;
}

export enum PartialAcceptTriggerKind {
    Unknown = 0,
    Word = 1,
    Line = 2,
    Suggest = 3
}

export enum InlineCompletionEndOfLifeReasonKind {
    Accepted = 0,
    Rejected = 1,
    Ignored = 2
}

export enum InlineCompletionDisplayLocationKind {
    Code = 1,
    Label = 2
}

export enum StatusBarAlignment {
    Left = 1,
    Right = 2
}

export function asStatusBarItemIdentifier(extension: ExtensionIdentifier, id: string): string {
    return `${ExtensionIdentifier.toKey(extension)}.${id}`;
}

export enum TextEditorLineNumbersStyle {
    Off = 0,
    On = 1,
    Relative = 2,
    Interval = 3
}

export enum TextDocumentSaveReason {
    Manual = 1,
    AfterDelay = 2,
    FocusOut = 3
}

export enum TextEditorRevealType {
    Default = 0,
    InCenter = 1,
    InCenterIfOutsideViewport = 2,
    AtTop = 3
}

export enum TextEditorSelectionChangeKind {
    Keyboard = 1,
    Mouse = 2,
    Command = 3
}

export enum TextEditorChangeKind {
    Addition = 1,
    Deletion = 2,
    Modification = 3
}

export enum TextDocumentChangeReason {
    Undo = 1,
    Redo = 2
}

/**
 * These values match very carefully the values of `TrackedRangeStickiness`
 */
export enum DecorationRangeBehavior {
    /**
     * TrackedRangeStickiness.AlwaysGrowsWhenTypingAtEdges
     */
    OpenOpen = 0,
    /**
     * TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges
     */
    ClosedClosed = 1,
    /**
     * TrackedRangeStickiness.GrowsOnlyWhenTypingBefore
     */
    OpenClosed = 2,
    /**
     * TrackedRangeStickiness.GrowsOnlyWhenTypingAfter
     */
    ClosedOpen = 3
}

export const selectionChangeKind = Object.assign(TextEditorSelectionChangeKind, {
    fromValue(s: string | undefined) {
        switch (s) {
            case 'keyboard':
                return TextEditorSelectionChangeKind.Keyboard;
            case 'mouse':
                return TextEditorSelectionChangeKind.Mouse;
            case TextEditorSelectionSource.PROGRAMMATIC:
            case TextEditorSelectionSource.JUMP:
            case TextEditorSelectionSource.NAVIGATION:
                return TextEditorSelectionChangeKind.Command;
        }
        return undefined;
    }
});

export enum SyntaxTokenType {
    Other = 0,
    Comment = 1,
    String = 2,
    RegEx = 3
}
export const syntaxTokenType = Object.assign(SyntaxTokenType, {
    toString(v: unknown): 'other' | 'comment' | 'string' | 'regex' {
        switch (v) {
            case SyntaxTokenType.Other:
                return 'other';
            case SyntaxTokenType.Comment:
                return 'comment';
            case SyntaxTokenType.String:
                return 'string';
            case SyntaxTokenType.RegEx:
                return 'regex';
        }
        return 'other';
    }
});

@es5ClassCompat
export class DocumentLink {
    range: Range;

    target?: URI;

    tooltip?: string;

    constructor(range: Range, target: URI | undefined) {
        if (target && !URI.isUri(target)) {
            throw illegalArgument('target');
        }
        if (!Range.isRange(range) || range.isEmpty) {
            throw illegalArgument('range');
        }
        this.range = range;
        this.target = target;
    }
}

@es5ClassCompat
export class Color {
    readonly red: number;
    readonly green: number;
    readonly blue: number;
    readonly alpha: number;

    constructor(red: number, green: number, blue: number, alpha: number) {
        this.red = red;
        this.green = green;
        this.blue = blue;
        this.alpha = alpha;
    }
}

export type IColorFormat = string | { opaque: string; transparent: string };

@es5ClassCompat
export class ColorInformation {
    range: Range;

    color: Color;

    constructor(range: Range, color: Color) {
        if (color && !(color instanceof Color)) {
            throw illegalArgument('color');
        }
        if (!Range.isRange(range) || range.isEmpty) {
            throw illegalArgument('range');
        }
        this.range = range;
        this.color = color;
    }
}

@es5ClassCompat
export class ColorPresentation {
    label: string;
    textEdit?: TextEdit;
    additionalTextEdits?: TextEdit[];

    constructor(label: string) {
        if (!label || typeof label !== 'string') {
            throw illegalArgument('label');
        }
        this.label = label;
    }
}

export enum ColorFormat {
    RGB = 0,
    HEX = 1,
    HSL = 2
}

export enum SourceControlInputBoxValidationType {
    Error = 0,
    Warning = 1,
    Information = 2
}

export enum TerminalExitReason {
    Unknown = 0,
    Shutdown = 1,
    Process = 2,
    User = 3,
    Extension = 4
}

export enum TerminalShellExecutionCommandLineConfidence {
    Low = 0,
    Medium = 1,
    High = 2
}

export enum TerminalShellType {
    Sh = 1,
    Bash = 2,
    Fish = 3,
    Csh = 4,
    Ksh = 5,
    Zsh = 6,
    CommandPrompt = 7,
    GitBash = 8,
    PowerShell = 9,
    Python = 10,
    Julia = 11,
    NuShell = 12,
    Node = 13,
    Xonsh = 14
}

export class TerminalLink implements vscode.TerminalLink {
    constructor(
        public startIndex: number,
        public length: number,
        public tooltip?: string
    ) {
        if (typeof startIndex !== 'number' || startIndex < 0) {
            throw illegalArgument('startIndex');
        }
        if (typeof length !== 'number' || length < 1) {
            throw illegalArgument('length');
        }
        if (tooltip !== undefined && typeof tooltip !== 'string') {
            throw illegalArgument('tooltip');
        }
    }
}

export class TerminalQuickFixOpener {
    uri: vscode.Uri;
    constructor(uri: vscode.Uri) {
        this.uri = uri;
    }
}

export class TerminalQuickFixCommand {
    terminalCommand: string;
    constructor(terminalCommand: string) {
        this.terminalCommand = terminalCommand;
    }
}

export enum TerminalLocation {
    Panel = 1,
    Editor = 2
}

export class TerminalProfile implements vscode.TerminalProfile {
    constructor(public options: vscode.TerminalOptions | vscode.ExtensionTerminalOptions) {
        if (typeof options !== 'object') {
            throw illegalArgument('options');
        }
    }
}

export enum TerminalCompletionItemKind {
    File = 0,
    Folder = 1,
    Method = 2,
    Alias = 3,
    Argument = 4,
    Option = 5,
    OptionValue = 6,
    Flag = 7,
    SymbolicLinkFile = 8,
    SymbolicLinkFolder = 9,
    ScmCommit = 10,
    ScmBranch = 11,
    ScmTag = 12,
    ScmStash = 13,
    ScmRemote = 14,
    PullRequest = 15,
    PullRequestDone = 16
}

export class TerminalCompletionItem implements vscode.TerminalCompletionItem {
    label: string | CompletionItemLabel;
    replacementRange: readonly [number, number];
    detail?: string | undefined;
    documentation?: string | vscode.MarkdownString | undefined;
    kind?: TerminalCompletionItemKind | undefined;
    isFile?: boolean | undefined;
    isDirectory?: boolean | undefined;
    isKeyword?: boolean | undefined;

    constructor(
        label: string | CompletionItemLabel,
        replacementRange: readonly [number, number],
        kind?: TerminalCompletionItemKind,
        detail?: string,
        documentation?: string | vscode.MarkdownString,
        isFile?: boolean,
        isDirectory?: boolean,
        isKeyword?: boolean
    ) {
        this.label = label;
        this.replacementRange = replacementRange;
        this.kind = kind;
        this.detail = detail;
        this.documentation = documentation;
        this.isFile = isFile;
        this.isDirectory = isDirectory;
        this.isKeyword = isKeyword;
    }
}

/**
 * Represents a collection of {@link CompletionItem completion items} to be presented
 * in the editor.
 */
export class TerminalCompletionList<T extends TerminalCompletionItem = TerminalCompletionItem> {
    /**
     * Resources should be shown in the completions list
     */
    resourceOptions?: TerminalCompletionResourceOptions;

    /**
     * The completion items.
     */
    items: T[];

    /**
     * Creates a new completion list.
     *
     * @param items The completion items.
     * @param isIncomplete The list is not complete.
     */
    constructor(items?: T[], resourceOptions?: TerminalCompletionResourceOptions) {
        this.items = items ?? [];
        this.resourceOptions = resourceOptions;
    }
}

export interface TerminalCompletionResourceOptions {
    showFiles?: boolean;
    showDirectories?: boolean;
    fileExtensions?: string[];
    cwd?: vscode.Uri;
}

export enum ProgressLocation {
    SourceControl = 1,
    Window = 10,
    Notification = 15
}

export const ViewBadge = {
    isViewBadge(this: void, thing: unknown): thing is vscode.ViewBadge {
        const viewBadgeThing = thing as vscode.ViewBadge;

        if (!isNumber(viewBadgeThing.value)) {
            console.log('INVALID view badge, invalid value', viewBadgeThing.value);
            return false;
        }
        if (viewBadgeThing.tooltip && !isString(viewBadgeThing.tooltip)) {
            console.log('INVALID view badge, invalid tooltip', viewBadgeThing.tooltip);
            return false;
        }
        return true;
    }
};

@es5ClassCompat
export class TreeItem {
    label?: string | vscode.TreeItemLabel;
    resourceUri?: URI;
    iconPath?: string | URI | { light: string | URI; dark: string | URI } | ThemeIcon;
    command?: vscode.Command;
    contextValue?: string;
    tooltip?: string | vscode.MarkdownString;
    checkboxState?: vscode.TreeItemCheckboxState;

    static isTreeItem(thing: unknown, _extension: IExtensionDescription): thing is TreeItem {
        const treeItemThing = thing as vscode.TreeItem;

        if (treeItemThing.checkboxState !== undefined) {
            const checkbox: TreeItemCheckboxState | undefined = isNumber(treeItemThing.checkboxState)
                ? treeItemThing.checkboxState
                : isObject(treeItemThing.checkboxState) && isNumber(treeItemThing.checkboxState.state)
                  ? treeItemThing.checkboxState.state
                  : undefined;
            const tooltip =
                !isNumber(treeItemThing.checkboxState) && isObject(treeItemThing.checkboxState)
                    ? treeItemThing.checkboxState.tooltip
                    : undefined;
            if (
                checkbox === undefined ||
                (checkbox !== TreeItemCheckboxState.Checked && checkbox !== TreeItemCheckboxState.Unchecked) ||
                (tooltip !== undefined && !isString(tooltip))
            ) {
                console.log('INVALID tree item, invalid checkboxState', treeItemThing.checkboxState);
                return false;
            }
        }

        if (thing instanceof TreeItem) {
            return true;
        }

        if (treeItemThing.label !== undefined && !isString(treeItemThing.label) && !treeItemThing.label?.label) {
            console.log('INVALID tree item, invalid label', treeItemThing.label);
            return false;
        }
        if (treeItemThing.id !== undefined && !isString(treeItemThing.id)) {
            console.log('INVALID tree item, invalid id', treeItemThing.id);
            return false;
        }
        if (
            treeItemThing.iconPath !== undefined &&
            !isString(treeItemThing.iconPath) &&
            !URI.isUri(treeItemThing.iconPath) &&
            (!treeItemThing.iconPath || !isString((treeItemThing.iconPath as vscode.ThemeIcon).id))
        ) {
            const asLightAndDarkThing = treeItemThing.iconPath as { light: string | URI; dark: string | URI } | null;
            if (
                !asLightAndDarkThing ||
                (!isString(asLightAndDarkThing.light) &&
                    !URI.isUri(asLightAndDarkThing.light) &&
                    !isString(asLightAndDarkThing.dark) &&
                    !URI.isUri(asLightAndDarkThing.dark))
            ) {
                console.log('INVALID tree item, invalid iconPath', treeItemThing.iconPath);
                return false;
            }
        }
        if (
            treeItemThing.description !== undefined &&
            !isString(treeItemThing.description) &&
            typeof treeItemThing.description !== 'boolean'
        ) {
            console.log('INVALID tree item, invalid description', treeItemThing.description);
            return false;
        }
        if (treeItemThing.resourceUri !== undefined && !URI.isUri(treeItemThing.resourceUri)) {
            console.log('INVALID tree item, invalid resourceUri', treeItemThing.resourceUri);
            return false;
        }
        if (
            treeItemThing.tooltip !== undefined &&
            !isString(treeItemThing.tooltip) &&
            !(treeItemThing.tooltip instanceof MarkdownString)
        ) {
            console.log('INVALID tree item, invalid tooltip', treeItemThing.tooltip);
            return false;
        }
        if (treeItemThing.command !== undefined && !treeItemThing.command.command) {
            console.log('INVALID tree item, invalid command', treeItemThing.command);
            return false;
        }
        const collapsibleState: TreeItemCollapsibleState | undefined = treeItemThing.collapsibleState;
        if (
            collapsibleState !== undefined &&
            (collapsibleState < TreeItemCollapsibleState.None || collapsibleState > TreeItemCollapsibleState.Expanded)
        ) {
            console.log('INVALID tree item, invalid collapsibleState', treeItemThing.collapsibleState);
            return false;
        }
        if (treeItemThing.contextValue !== undefined && !isString(treeItemThing.contextValue)) {
            console.log('INVALID tree item, invalid contextValue', treeItemThing.contextValue);
            return false;
        }
        if (treeItemThing.accessibilityInformation !== undefined && !treeItemThing.accessibilityInformation?.label) {
            console.log('INVALID tree item, invalid accessibilityInformation', treeItemThing.accessibilityInformation);
            return false;
        }

        return true;
    }

    constructor(label: string | vscode.TreeItemLabel, collapsibleState?: vscode.TreeItemCollapsibleState);
    constructor(resourceUri: URI, collapsibleState?: vscode.TreeItemCollapsibleState);
    constructor(
        arg1: string | vscode.TreeItemLabel | URI,
        public collapsibleState: vscode.TreeItemCollapsibleState = TreeItemCollapsibleState.None
    ) {
        if (URI.isUri(arg1)) {
            this.resourceUri = arg1;
        } else {
            this.label = arg1;
        }
    }
}

export enum TreeItemCollapsibleState {
    None = 0,
    Collapsed = 1,
    Expanded = 2
}

export enum TreeItemCheckboxState {
    Unchecked = 0,
    Checked = 1
}

@es5ClassCompat
export class DataTransferItem implements vscode.DataTransferItem {
    asString(): Promise<string> {
        return asPromise(() => (typeof this.value === 'string' ? this.value : JSON.stringify(this.value)));
    }

    asFile(): undefined | vscode.DataTransferFile {
        return undefined;
    }

    constructor(public readonly value: unknown) {}
}

/**
 * A data transfer item that has been created by VS Code instead of by a extension.
 *
 * Intentionally not exported to extensions.
 */
export class InternalDataTransferItem extends DataTransferItem {}

/**
 * A data transfer item for a file.
 *
 * Intentionally not exported to extensions as only we can create these.
 */
export class InternalFileDataTransferItem extends InternalDataTransferItem {
    readonly #file: vscode.DataTransferFile;

    constructor(file: vscode.DataTransferFile) {
        super('');
        this.#file = file;
    }

    override asFile() {
        return this.#file;
    }
}

/**
 * Intentionally not exported to extensions
 */
export class DataTransferFile implements vscode.DataTransferFile {
    public readonly name: string;
    public readonly uri: vscode.Uri | undefined;

    public readonly _itemId: string;
    private readonly _getData: () => Promise<Uint8Array>;

    constructor(name: string, uri: vscode.Uri | undefined, itemId: string, getData: () => Promise<Uint8Array>) {
        this.name = name;
        this.uri = uri;
        this._itemId = itemId;
        this._getData = getData;
    }

    data(): Promise<Uint8Array> {
        return this._getData();
    }
}

@es5ClassCompat
export class DataTransfer implements vscode.DataTransfer {
    #items = new Map<string, vscode.DataTransferItem[]>();

    constructor(init?: Iterable<readonly [string, vscode.DataTransferItem]>) {
        for (const [mime, item] of init ?? []) {
            const existing = this.#items.get(this.#normalizeMime(mime));
            if (existing) {
                existing.push(item);
            } else {
                this.#items.set(this.#normalizeMime(mime), [item]);
            }
        }
    }

    get(mimeType: string): vscode.DataTransferItem | undefined {
        return this.#items.get(this.#normalizeMime(mimeType))?.[0];
    }

    set(mimeType: string, value: vscode.DataTransferItem): void {
        // This intentionally overwrites all entries for a given mimetype.
        // This is similar to how the DOM DataTransfer type works
        this.#items.set(this.#normalizeMime(mimeType), [value]);
    }

    forEach(
        callbackfn: (value: vscode.DataTransferItem, key: string, dataTransfer: DataTransfer) => void,
        thisArg?: unknown
    ): void {
        for (const [mime, items] of this.#items) {
            for (const item of items) {
                callbackfn.call(thisArg, item, mime, this);
            }
        }
    }

    *[Symbol.iterator](): IterableIterator<[mimeType: string, item: vscode.DataTransferItem]> {
        for (const [mime, items] of this.#items) {
            for (const item of items) {
                yield [mime, item];
            }
        }
    }

    #normalizeMime(mimeType: string): string {
        return mimeType.toLowerCase();
    }
}

@es5ClassCompat
export class DocumentDropEdit {
    title?: string;

    id: string | undefined;

    insertText: string;

    additionalEdit?: WorkspaceEdit;

    kind?: DocumentDropOrPasteEditKind;

    constructor(insertText: string, title?: string, kind?: DocumentDropOrPasteEditKind) {
        this.insertText = insertText;
        this.title = title;
        this.kind = kind;
    }
}

export enum DocumentPasteTriggerKind {
    Automatic = 0,
    PasteAs = 1
}

export class DocumentDropOrPasteEditKind {
    static Empty: DocumentDropOrPasteEditKind;
    static Text: DocumentDropOrPasteEditKind;
    static TextUpdateImports: DocumentDropOrPasteEditKind;

    private static sep = '.';

    constructor(public readonly value: string) {}

    public append(...parts: string[]): DocumentDropOrPasteEditKind {
        return new DocumentDropOrPasteEditKind(
            (this.value ? [this.value, ...parts] : parts).join(DocumentDropOrPasteEditKind.sep)
        );
    }

    public intersects(other: DocumentDropOrPasteEditKind): boolean {
        return this.contains(other) || other.contains(this);
    }

    public contains(other: DocumentDropOrPasteEditKind): boolean {
        return this.value === other.value || other.value.startsWith(this.value + DocumentDropOrPasteEditKind.sep);
    }
}
DocumentDropOrPasteEditKind.Empty = new DocumentDropOrPasteEditKind('');
DocumentDropOrPasteEditKind.Text = new DocumentDropOrPasteEditKind('text');
DocumentDropOrPasteEditKind.TextUpdateImports = DocumentDropOrPasteEditKind.Text.append('updateImports');

export class DocumentPasteEdit {
    title: string;
    insertText: string;
    additionalEdit?: WorkspaceEdit;
    kind: DocumentDropOrPasteEditKind;

    constructor(insertText: string, title: string, kind: DocumentDropOrPasteEditKind) {
        this.title = title;
        this.insertText = insertText;
        this.kind = kind;
    }
}

@es5ClassCompat
export class ThemeIcon {
    static File: ThemeIcon;
    static Folder: ThemeIcon;

    readonly id: string;
    readonly color?: ThemeColor;

    constructor(id: string, color?: ThemeColor) {
        this.id = id;
        this.color = color;
    }

    static isThemeIcon(thing: { id?: unknown }) {
        if (typeof thing.id !== 'string') {
            console.log('INVALID ThemeIcon, invalid id', thing.id);
            return false;
        }
        return true;
    }
}
ThemeIcon.File = new ThemeIcon('file');
ThemeIcon.Folder = new ThemeIcon('folder');

@es5ClassCompat
export class ThemeColor {
    id: string;
    constructor(id: string) {
        this.id = id;
    }
}

export enum ConfigurationTarget {
    Global = 1,

    Workspace = 2,

    WorkspaceFolder = 3
}

@es5ClassCompat
export class RelativePattern implements IRelativePattern {
    pattern: string;

    private _base!: string;
    get base(): string {
        return this._base;
    }
    set base(base: string) {
        this._base = base;
        this._baseUri = URI.file(base);
    }

    private _baseUri!: URI;
    get baseUri(): URI {
        return this._baseUri;
    }
    set baseUri(baseUri: URI) {
        this._baseUri = baseUri;
        this._base = baseUri.fsPath;
    }

    constructor(base: vscode.WorkspaceFolder | URI | string, pattern: string) {
        if (typeof base !== 'string') {
            if (!base || (!URI.isUri(base) && !URI.isUri(base.uri))) {
                throw illegalArgument('base');
            }
        }

        if (typeof pattern !== 'string') {
            throw illegalArgument('pattern');
        }

        if (typeof base === 'string') {
            this.baseUri = URI.file(base);
        } else if (URI.isUri(base)) {
            this.baseUri = base;
        } else {
            this.baseUri = base.uri;
        }

        this.pattern = pattern;
    }

    toJSON(): IRelativePatternDto {
        return { pattern: this.pattern, base: this.base, baseUri: this.baseUri.toJSON() };
    }
}

@es5ClassCompat
export class EvaluatableExpression implements vscode.EvaluatableExpression {
    readonly range: vscode.Range;
    readonly expression?: string;

    constructor(range: vscode.Range, expression?: string) {
        this.range = range;
        this.expression = expression;
    }
}

export enum InlineCompletionTriggerKind {
    Invoke = 0,
    Automatic = 1
}

export enum InlineCompletionsDisposeReasonKind {
    Other = 0,
    Empty = 1,
    TokenCancellation = 2,
    LostRace = 3,
    NotTaken = 4
}

@es5ClassCompat
export class InlineValueText implements vscode.InlineValueText {
    readonly range: Range;
    readonly text: string;

    constructor(range: Range, text: string) {
        this.range = range;
        this.text = text;
    }
}

@es5ClassCompat
export class InlineValueVariableLookup implements vscode.InlineValueVariableLookup {
    readonly range: Range;
    readonly variableName?: string;
    readonly caseSensitiveLookup: boolean;

    constructor(range: Range, variableName?: string, caseSensitiveLookup: boolean = true) {
        this.range = range;
        this.variableName = variableName;
        this.caseSensitiveLookup = caseSensitiveLookup;
    }
}

@es5ClassCompat
export class InlineValueEvaluatableExpression implements vscode.InlineValueEvaluatableExpression {
    readonly range: Range;
    readonly expression?: string;

    constructor(range: Range, expression?: string) {
        this.range = range;
        this.expression = expression;
    }
}

@es5ClassCompat
export class InlineValueContext implements vscode.InlineValueContext {
    readonly frameId: number;
    readonly stoppedLocation: vscode.Range;

    constructor(frameId: number, range: vscode.Range) {
        this.frameId = frameId;
        this.stoppedLocation = range;
    }
}

export enum NewSymbolNameTag {
    AIGenerated = 1
}

export enum NewSymbolNameTriggerKind {
    Invoke = 0,
    Automatic = 1
}

export class NewSymbolName implements vscode.NewSymbolName {
    readonly newSymbolName: string;
    readonly tags?: readonly vscode.NewSymbolNameTag[] | undefined;

    constructor(newSymbolName: string, tags?: readonly NewSymbolNameTag[]) {
        this.newSymbolName = newSymbolName;
        this.tags = tags;
    }
}

//#region file api

export enum FileChangeType {
    Changed = 1,
    Created = 2,
    Deleted = 3
}

@es5ClassCompat
export class FileSystemError extends Error {
    static FileExists(this: void, messageOrUri?: string | URI): FileSystemError {
        return new FileSystemError(messageOrUri, FileSystemProviderErrorCode.FileExists, FileSystemError.FileExists);
    }
    static FileNotFound(this: void, messageOrUri?: string | URI): FileSystemError {
        return new FileSystemError(
            messageOrUri,
            FileSystemProviderErrorCode.FileNotFound,
            FileSystemError.FileNotFound
        );
    }
    static FileNotADirectory(this: void, messageOrUri?: string | URI): FileSystemError {
        return new FileSystemError(
            messageOrUri,
            FileSystemProviderErrorCode.FileNotADirectory,
            FileSystemError.FileNotADirectory
        );
    }
    static FileIsADirectory(this: void, messageOrUri?: string | URI): FileSystemError {
        return new FileSystemError(
            messageOrUri,
            FileSystemProviderErrorCode.FileIsADirectory,
            FileSystemError.FileIsADirectory
        );
    }
    static NoPermissions(this: void, messageOrUri?: string | URI): FileSystemError {
        return new FileSystemError(
            messageOrUri,
            FileSystemProviderErrorCode.NoPermissions,
            FileSystemError.NoPermissions
        );
    }
    static Unavailable(this: void, messageOrUri?: string | URI): FileSystemError {
        return new FileSystemError(messageOrUri, FileSystemProviderErrorCode.Unavailable, FileSystemError.Unavailable);
    }

    readonly code: string;

    constructor(
        uriOrMessage?: string | URI,
        code: FileSystemProviderErrorCode = FileSystemProviderErrorCode.Unknown,
        terminator?: (...args: never[]) => unknown
    ) {
        super(URI.isUri(uriOrMessage) ? uriOrMessage.toString(true) : uriOrMessage);

        this.code = terminator?.name ?? 'Unknown';

        // mark the error as file system provider error so that
        // we can extract the error code on the receiving side
        markAsFileSystemProviderError(this, code);

        // workaround when extending builtin objects and when compiling to ES5, see:
        // https://github.com/microsoft/TypeScript-wiki/blob/master/Breaking-Changes.md#extending-built-ins-like-error-array-and-map-may-no-longer-work
        Object.setPrototypeOf(this, FileSystemError.prototype);

        if (typeof Error.captureStackTrace === 'function' && typeof terminator === 'function') {
            // nice stack traces
            Error.captureStackTrace(this, terminator);
        }
    }
}

//#endregion

//#region folding api

@es5ClassCompat
export class FoldingRange {
    start: number;

    end: number;

    kind?: FoldingRangeKind;

    constructor(start: number, end: number, kind?: FoldingRangeKind) {
        this.start = start;
        this.end = end;
        this.kind = kind;
    }
}

export enum FoldingRangeKind {
    Comment = 1,
    Imports = 2,
    Region = 3
}

//#endregion

//#region Comment
export enum CommentThreadCollapsibleState {
    /**
     * Determines an item is collapsed
     */
    Collapsed = 0,
    /**
     * Determines an item is expanded
     */
    Expanded = 1
}

export enum CommentMode {
    Editing = 0,
    Preview = 1
}

export enum CommentState {
    Published = 0,
    Draft = 1
}

export enum CommentThreadState {
    Unresolved = 0,
    Resolved = 1
}

export enum CommentThreadApplicability {
    Current = 0,
    Outdated = 1
}

export enum CommentThreadFocus {
    Reply = 1,
    Comment = 2
}

//#endregion

//#region Semantic Coloring

export class SemanticTokensLegend {
    public readonly tokenTypes: string[];
    public readonly tokenModifiers: string[];

    constructor(tokenTypes: string[], tokenModifiers: string[] = []) {
        this.tokenTypes = tokenTypes;
        this.tokenModifiers = tokenModifiers;
    }
}

function isStrArrayOrUndefined(arg: unknown): arg is string[] | undefined {
    return typeof arg === 'undefined' || isStringArray(arg);
}

export class SemanticTokensBuilder {
    private _prevLine: number;
    private _prevChar: number;
    private _dataIsSortedAndDeltaEncoded: boolean;
    private _data: number[];
    private _dataLen: number;
    private _tokenTypeStrToInt: Map<string, number>;
    private _tokenModifierStrToInt: Map<string, number>;
    private _hasLegend: boolean;

    constructor(legend?: vscode.SemanticTokensLegend) {
        this._prevLine = 0;
        this._prevChar = 0;
        this._dataIsSortedAndDeltaEncoded = true;
        this._data = [];
        this._dataLen = 0;
        this._tokenTypeStrToInt = new Map<string, number>();
        this._tokenModifierStrToInt = new Map<string, number>();
        this._hasLegend = false;
        if (legend) {
            this._hasLegend = true;
            for (let i = 0, len = legend.tokenTypes.length; i < len; i++) {
                this._tokenTypeStrToInt.set(legend.tokenTypes[i], i);
            }
            for (let i = 0, len = legend.tokenModifiers.length; i < len; i++) {
                this._tokenModifierStrToInt.set(legend.tokenModifiers[i], i);
            }
        }
    }

    public push(line: number, char: number, length: number, tokenType: number, tokenModifiers?: number): void;
    public push(range: Range, tokenType: string, tokenModifiers?: string[]): void;
    public push(arg0: unknown, arg1: unknown, arg2: unknown, arg3?: unknown, arg4?: unknown): void {
        if (
            typeof arg0 === 'number' &&
            typeof arg1 === 'number' &&
            typeof arg2 === 'number' &&
            typeof arg3 === 'number' &&
            (typeof arg4 === 'number' || typeof arg4 === 'undefined')
        ) {
            // 1st overload
            return this._pushEncoded(arg0, arg1, arg2, arg3, arg4 ?? 0);
        }
        if (Range.isRange(arg0) && typeof arg1 === 'string' && isStrArrayOrUndefined(arg2)) {
            // 2nd overload
            return this._push(arg0, arg1, arg2);
        }
        throw illegalArgument();
    }

    private _push(range: vscode.Range, tokenType: string, tokenModifiers?: string[]): void {
        if (!this._hasLegend) {
            throw new Error('Legend must be provided in constructor');
        }
        if (range.start.line !== range.end.line) {
            throw new Error('`range` cannot span multiple lines');
        }
        if (!this._tokenTypeStrToInt.has(tokenType)) {
            throw new Error('`tokenType` is not in the provided legend');
        }
        const line = range.start.line;
        const char = range.start.character;
        const length = range.end.character - range.start.character;
        const nTokenType = this._tokenTypeStrToInt.get(tokenType)!;
        let nTokenModifiers = 0;
        if (tokenModifiers) {
            for (const tokenModifier of tokenModifiers) {
                if (!this._tokenModifierStrToInt.has(tokenModifier)) {
                    throw new Error('`tokenModifier` is not in the provided legend');
                }
                const nTokenModifier = this._tokenModifierStrToInt.get(tokenModifier)!;
                nTokenModifiers |= (1 << nTokenModifier) >>> 0;
            }
        }
        this._pushEncoded(line, char, length, nTokenType, nTokenModifiers);
    }

    private _pushEncoded(line: number, char: number, length: number, tokenType: number, tokenModifiers: number): void {
        if (
            this._dataIsSortedAndDeltaEncoded &&
            (line < this._prevLine || (line === this._prevLine && char < this._prevChar))
        ) {
            // push calls were ordered and are no longer ordered
            this._dataIsSortedAndDeltaEncoded = false;

            // Remove delta encoding from data
            const tokenCount = (this._data.length / 5) | 0;
            let prevLine = 0;
            let prevChar = 0;
            for (let i = 0; i < tokenCount; i++) {
                let line = this._data[5 * i];
                let char = this._data[5 * i + 1];

                if (line === 0) {
                    // on the same line as previous token
                    line = prevLine;
                    char += prevChar;
                } else {
                    // on a different line than previous token
                    line += prevLine;
                }

                this._data[5 * i] = line;
                this._data[5 * i + 1] = char;

                prevLine = line;
                prevChar = char;
            }
        }

        let pushLine = line;
        let pushChar = char;
        if (this._dataIsSortedAndDeltaEncoded && this._dataLen > 0) {
            pushLine -= this._prevLine;
            if (pushLine === 0) {
                pushChar -= this._prevChar;
            }
        }

        this._data[this._dataLen++] = pushLine;
        this._data[this._dataLen++] = pushChar;
        this._data[this._dataLen++] = length;
        this._data[this._dataLen++] = tokenType;
        this._data[this._dataLen++] = tokenModifiers;

        this._prevLine = line;
        this._prevChar = char;
    }

    private static _sortAndDeltaEncode(data: number[]): Uint32Array {
        const pos: number[] = [];
        const tokenCount = (data.length / 5) | 0;
        for (let i = 0; i < tokenCount; i++) {
            pos[i] = i;
        }
        pos.sort((a, b) => {
            const aLine = data[5 * a];
            const bLine = data[5 * b];
            if (aLine === bLine) {
                const aChar = data[5 * a + 1];
                const bChar = data[5 * b + 1];
                return aChar - bChar;
            }
            return aLine - bLine;
        });
        const result = new Uint32Array(data.length);
        let prevLine = 0;
        let prevChar = 0;
        for (let i = 0; i < tokenCount; i++) {
            const srcOffset = 5 * pos[i];
            const line = data[srcOffset + 0];
            const char = data[srcOffset + 1];
            const length = data[srcOffset + 2];
            const tokenType = data[srcOffset + 3];
            const tokenModifiers = data[srcOffset + 4];

            const pushLine = line - prevLine;
            const pushChar = pushLine === 0 ? char - prevChar : char;

            const dstOffset = 5 * i;
            result[dstOffset + 0] = pushLine;
            result[dstOffset + 1] = pushChar;
            result[dstOffset + 2] = length;
            result[dstOffset + 3] = tokenType;
            result[dstOffset + 4] = tokenModifiers;

            prevLine = line;
            prevChar = char;
        }

        return result;
    }

    public build(resultId?: string): SemanticTokens {
        if (!this._dataIsSortedAndDeltaEncoded) {
            return new SemanticTokens(SemanticTokensBuilder._sortAndDeltaEncode(this._data), resultId);
        }
        return new SemanticTokens(new Uint32Array(this._data), resultId);
    }
}

export class SemanticTokens {
    readonly resultId: string | undefined;
    readonly data: Uint32Array;

    constructor(data: Uint32Array, resultId?: string) {
        this.resultId = resultId;
        this.data = data;
    }
}

export class SemanticTokensEdit {
    readonly start: number;
    readonly deleteCount: number;
    readonly data: Uint32Array | undefined;

    constructor(start: number, deleteCount: number, data?: Uint32Array) {
        this.start = start;
        this.deleteCount = deleteCount;
        this.data = data;
    }
}

export class SemanticTokensEdits {
    readonly resultId: string | undefined;
    readonly edits: SemanticTokensEdit[];

    constructor(edits: SemanticTokensEdit[], resultId?: string) {
        this.resultId = resultId;
        this.edits = edits;
    }
}

//#endregion

export enum QuickInputButtonLocation {
    Title = 1,
    Inline = 2,
    Input = 3
}

@es5ClassCompat
export class QuickInputButtons {
    static readonly Back: vscode.QuickInputButton = { iconPath: new ThemeIcon('arrow-left') };

    private constructor() {}
}

export enum QuickPickItemKind {
    Separator = -1,
    Default = 0
}

export enum InputBoxValidationSeverity {
    Info = 1,
    Warning = 2,
    Error = 3
}

export enum ExtensionKind {
    UI = 1,
    Workspace = 2
}

export enum WorkbenchMode {
    Editor = 1,
    Agents = 2
}

export class FileDecoration {
    static validate(d: FileDecoration): boolean {
        if (typeof d.badge === 'string') {
            let len = nextCharLength(d.badge, 0);
            if (len < d.badge.length) {
                len += nextCharLength(d.badge, len);
            }
            if (d.badge.length > len) {
                throw new Error(`The 'badge'-property must be undefined or a short character`);
            }
        } else if (d.badge) {
            if (!ThemeIcon.isThemeIcon(d.badge)) {
                throw new Error(`The 'badge'-property is not a valid ThemeIcon`);
            }
        }
        if (!d.color && !d.badge && !d.tooltip) {
            throw new Error(`The decoration is empty`);
        }
        return true;
    }

    badge?: string | vscode.ThemeIcon;
    tooltip?: string;
    color?: vscode.ThemeColor;
    propagate?: boolean;

    constructor(badge?: string | ThemeIcon, tooltip?: string, color?: ThemeColor) {
        this.badge = badge;
        this.tooltip = tooltip;
        this.color = color;
    }
}

//#region Theming

@es5ClassCompat
export class ColorTheme implements vscode.ColorTheme {
    constructor(public readonly kind: ColorThemeKind) {}
}

export enum ColorThemeKind {
    Light = 1,
    Dark = 2,
    HighContrast = 3,
    HighContrastLight = 4
}

//#endregion Theming
//#region Notebook

export class CellErrorStackFrame {
    /**
     * @param label The name of the stack frame
     * @param file The file URI of the stack frame
     * @param position The position of the stack frame within the file
     */
    constructor(
        public label: string,
        public uri?: vscode.Uri,
        public position?: Position
    ) {}
}

export enum NotebookCellExecutionState {
    Idle = 1,
    Pending = 2,
    Executing = 3
}

export enum NotebookCellStatusBarAlignment {
    Left = 1,
    Right = 2
}

export enum NotebookEditorRevealType {
    Default = 0,
    InCenter = 1,
    InCenterIfOutsideViewport = 2,
    AtTop = 3
}

export class NotebookCellStatusBarItem {
    constructor(
        public text: string,
        public alignment: NotebookCellStatusBarAlignment
    ) {}
}

export enum NotebookControllerAffinity {
    Default = 1,
    Preferred = 2
}

export enum NotebookControllerAffinity2 {
    Default = 1,
    Preferred = 2,
    Hidden = -1
}

export class NotebookRendererScript {
    public provides: readonly string[];

    constructor(
        public uri: vscode.Uri,
        provides: string | readonly string[] = []
    ) {
        this.provides = asArray(provides);
    }
}

export class NotebookKernelSourceAction {
    description?: string;
    detail?: string;
    command?: vscode.Command;
    constructor(public label: string) {}
}

export enum NotebookVariablesRequestKind {
    Named = 1,
    Indexed = 2
}

//#endregion

//#region Timeline

@es5ClassCompat
export class TimelineItem implements vscode.TimelineItem {
    label?: string;
    resourceUri?: URI;

    constructor(label: string, timestamp: number);
    constructor(resourceUri: URI, timestamp: number);
    constructor(
        arg1: string | URI,
        public timestamp: number
    ) {
        if (URI.isUri(arg1)) {
            this.resourceUri = arg1;
        } else {
            this.label = arg1;
        }
    }
}

export enum TimelineTriggerKind {
    Invoke = 1,
    Automatic = 2
}

//#endregion Timeline

//#region ExtensionContext

export enum ExtensionMode {
    /**
     * The extension is installed normally (for example, from the marketplace
     * or VSIX) in VS Code.
     */
    Production = 1,

    /**
     * The extension is running from an `--extensionDevelopmentPath` provided
     * when launching VS Code.
     */
    Development = 2,

    /**
     * The extension is running from an `--extensionDevelopmentPath` and
     * the extension host is running unit tests.
     */
    Test = 3
}

export enum ExtensionRuntime {
    /**
     * The extension is running in a NodeJS extension host. Runtime access to NodeJS APIs is available.
     */
    Node = 1,
    /**
     * The extension is running in a Webworker extension host. Runtime access is limited to Webworker APIs.
     */
    Webworker = 2
}

//#endregion ExtensionContext

export enum StandardTokenType {
    Other = 0,
    Comment = 1,
    String = 2,
    RegEx = 3
}

export enum SyntaxHighlightingTokenFontStyle {
    None = 0,
    Italic = 1,
    Bold = 2,
    Underline = 4,
    Strikethrough = 8
}

export class LinkedEditingRanges {
    constructor(
        public readonly ranges: Range[],
        public readonly wordPattern?: RegExp
    ) {}
}

//#region ports
export class PortAttributes {
    private _autoForwardAction: PortAutoForwardAction;

    constructor(autoForwardAction: PortAutoForwardAction) {
        this._autoForwardAction = autoForwardAction;
    }

    get autoForwardAction(): PortAutoForwardAction {
        return this._autoForwardAction;
    }
}
//#endregion ports

export enum ExternalUriOpenerPriority {
    None = 0,
    Option = 1,
    Default = 2,
    Preferred = 3
}

export enum WorkspaceTrustState {
    Untrusted = 0,
    Trusted = 1,
    Unspecified = 2
}

export enum PortAutoForwardAction {
    Notify = 1,
    OpenBrowser = 2,
    OpenPreview = 3,
    Silent = 4,
    Ignore = 5,
    OpenBrowserOnce = 6
}

export class TypeHierarchyItem {
    _sessionId?: string;
    _itemId?: string;

    kind: SymbolKind;
    tags?: SymbolTag[];
    name: string;
    detail?: string;
    uri: URI;
    range: Range;
    selectionRange: Range;

    constructor(kind: SymbolKind, name: string, detail: string, uri: URI, range: Range, selectionRange: Range) {
        this.kind = kind;
        this.name = name;
        this.detail = detail;
        this.uri = uri;
        this.range = range;
        this.selectionRange = selectionRange;
    }
}

//#region Tab Inputs

export class TextTabInput {
    constructor(readonly uri: URI) {}
}

export class TextDiffTabInput {
    constructor(
        readonly original: URI,
        readonly modified: URI
    ) {}
}

export class TextMergeTabInput {
    constructor(
        readonly base: URI,
        readonly input1: URI,
        readonly input2: URI,
        readonly result: URI
    ) {}
}

export class CustomEditorTabInput {
    constructor(
        readonly uri: URI,
        readonly viewType: string
    ) {}
}

export class WebviewEditorTabInput {
    constructor(readonly viewType: string) {}
}

export class NotebookEditorTabInput {
    constructor(
        readonly uri: URI,
        readonly notebookType: string
    ) {}
}

export class NotebookDiffEditorTabInput {
    constructor(
        readonly original: URI,
        readonly modified: URI,
        readonly notebookType: string
    ) {}
}

export class TerminalEditorTabInput {
    constructor() {}
}
export class InteractiveWindowInput {
    constructor(
        readonly uri: URI,
        readonly inputBoxUri: URI
    ) {}
}

export class ChatEditorTabInput {
    constructor() {}
}

export class TextMultiDiffTabInput {
    constructor(readonly textDiffs: TextDiffTabInput[]) {}
}
//#endregion

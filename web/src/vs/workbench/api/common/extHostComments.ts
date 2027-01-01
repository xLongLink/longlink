/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { debounce } from '@vswork/core/common/decorators.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter } from '@vswork/core/common/event.js';
import { DisposableStore, MutableDisposable } from '@vswork/core/common/lifecycle.js';
import { MarshalledId } from '@vswork/core/common/marshallingIds.js';
import { URI, UriComponents } from '@vswork/core/common/uri.js';
import { IRange } from '@vswork/editor/common/core/range.js';
import * as languages from '@vswork/editor/common/languages.js';
import { IExtensionDescription } from '@vswork/platform/extensions/common/extensions.js';
import type * as vscode from 'vscode';

import { MarshalledCommentThread } from '@/vs/workbench/common/comments.js';
import { checkProposedApiEnabled } from '@/vs/workbench/services/extensions/common/extensions.js';
import {
    CommentChanges,
    CommentThreadChanges,
    ExtHostCommentsShape,
    IMainContext,
    MainContext
} from '@/vs/workbench/api/common/extHost.protocol.js';
import { ExtHostCommands, isMarshalledArgument } from '@/vs/workbench/api/common/extHostCommands.js';
import { ExtHostDocuments } from '@/vs/workbench/api/common/extHostDocuments.js';
import * as extHostTypeConverter from '@/vs/workbench/api/common/extHostTypeConverters.js';
import * as types from '@/vs/workbench/api/common/extHostTypes.js';

type ProviderHandle = number;

interface ExtHostComments {
    createCommentController(extension: IExtensionDescription, id: string, label: string): vscode.CommentController;
}

export function createExtHostComments(
    mainContext: IMainContext,
    commands: ExtHostCommands,
    documents: ExtHostDocuments
): ExtHostCommentsShape & ExtHostComments {
    const proxy = mainContext.getProxy(MainContext.MainThreadComments);

    class ExtHostCommentsImpl implements ExtHostCommentsShape, ExtHostComments {
        private static handlePool = 0;

        private _commentControllers: Map<ProviderHandle, ExtHostCommentController> = new Map<
            ProviderHandle,
            ExtHostCommentController
        >();

        constructor() {
            commands.registerArgumentProcessor({
                processArgument: (arg) => {
                    if (isMarshalledArgument(arg, MarshalledId.CommentController)) {
                        const commentController = this._commentControllers.get(arg.handle);

                        if (!commentController) {
                            return arg;
                        }

                        return commentController.value;
                    } else if (isMarshalledArgument(arg, MarshalledId.CommentThread)) {
                        const marshalledCommentThread: MarshalledCommentThread = arg;
                        const commentController = this._commentControllers.get(
                            marshalledCommentThread.commentControlHandle
                        );

                        if (!commentController) {
                            return marshalledCommentThread;
                        }

                        const commentThread = commentController.getCommentThread(
                            marshalledCommentThread.commentThreadHandle
                        );

                        if (!commentThread) {
                            return marshalledCommentThread;
                        }

                        return commentThread.value;
                    } else if (
                        arg &&
                        (isMarshalledArgument(arg, MarshalledId.CommentThreadReply) ||
                            isMarshalledArgument(arg, MarshalledId.CommentThreadInstance))
                    ) {
                        const commentController = this._commentControllers.get(arg.thread.commentControlHandle);

                        if (!commentController) {
                            return arg;
                        }

                        const commentThread = commentController.getCommentThread(arg.thread.commentThreadHandle);

                        if (!commentThread) {
                            return arg;
                        }

                        if (isMarshalledArgument(arg, MarshalledId.CommentThreadInstance)) {
                            return commentThread.value;
                        }

                        return { thread: commentThread.value, text: arg.text };
                    } else if (isMarshalledArgument(arg, MarshalledId.CommentNode)) {
                        const commentController = this._commentControllers.get(arg.thread.commentControlHandle);

                        if (!commentController) {
                            return arg;
                        }

                        const commentThread = commentController.getCommentThread(arg.thread.commentThreadHandle);

                        if (!commentThread) {
                            return arg;
                        }

                        const commentUniqueId = arg.commentUniqueId;

                        const comment = commentThread.getCommentByUniqueId(commentUniqueId);

                        if (!comment) {
                            return arg;
                        }

                        return comment;
                    } else if (isMarshalledArgument(arg, MarshalledId.CommentThreadNode)) {
                        const commentController = this._commentControllers.get(arg.thread.commentControlHandle);

                        if (!commentController) {
                            return arg;
                        }

                        const commentThread = commentController.getCommentThread(arg.thread.commentThreadHandle);

                        if (!commentThread) {
                            return arg;
                        }

                        const body: string = arg.text;
                        const commentUniqueId = arg.commentUniqueId;

                        const comment = commentThread.getCommentByUniqueId(commentUniqueId);

                        if (!comment) {
                            return arg;
                        }

                        // If the old comment body was a markdown string, use a markdown string here too.
                        if (typeof comment.body === 'string') {
                            comment.body = body;
                        } else {
                            comment.body = new types.MarkdownString(body);
                        }
                        return comment;
                    }

                    return arg;
                }
            });
        }

        createCommentController(extension: IExtensionDescription, id: string, label: string): vscode.CommentController {
            const handle = ExtHostCommentsImpl.handlePool++;
            const commentController = new ExtHostCommentController(extension, handle, id, label, () => {
                this._commentControllers.delete(handle);
            });
            this._commentControllers.set(commentController.handle, commentController);

            return commentController.value;
        }

        $createCommentThreadTemplate(
            commentControllerHandle: number,
            uriComponents: UriComponents,
            range: IRange | undefined,
            editorId?: string
        ): Promise<void> {
            return asPromise(() => {
                const commentController = this._commentControllers.get(commentControllerHandle);

                if (!commentController) {
                    return;
                }

                commentController.$createCommentThreadTemplate(uriComponents, range, editorId);
            });
        }

        $setActiveComment(
            controllerHandle: number,
            commentInfo: { commentThreadHandle: number; uniqueIdInThread?: number }
        ): Promise<void> {
            return asPromise(() => {
                const commentController = this._commentControllers.get(controllerHandle);

                if (!commentController) {
                    return;
                }

                commentController.$setActiveComment(commentInfo ?? undefined);
            });
        }

        $updateCommentThreadTemplate(commentControllerHandle: number, threadHandle: number, range: IRange) {
            return asPromise(() => {
                const commentController = this._commentControllers.get(commentControllerHandle);

                if (!commentController) {
                    return;
                }

                commentController.$updateCommentThreadTemplate(threadHandle, range);
            });
        }

        $deleteCommentThread(commentControllerHandle: number, commentThreadHandle: number) {
            const commentController = this._commentControllers.get(commentControllerHandle);

            commentController?.$deleteCommentThread(commentThreadHandle);
        }

        $updateCommentThread(
            commentControllerHandle: number,
            commentThreadHandle: number,
            changes: CommentThreadChanges
        ) {
            return asPromise(() => {
                const commentController = this._commentControllers.get(commentControllerHandle);

                commentController?.$updateCommentThread(commentThreadHandle, changes);
            });
        }

        async $provideCommentingRanges(
            commentControllerHandle: number,
            uriComponents: UriComponents,
            token: CancellationToken
        ): Promise<{ ranges: IRange[]; fileComments: boolean } | undefined> {
            const commentController = this._commentControllers.get(commentControllerHandle);

            if (!commentController || !commentController.commentingRangeProvider) {
                return Promise.resolve(undefined);
            }

            const document = await documents.ensureDocumentData(URI.revive(uriComponents));
            return asPromise(async () => {
                const rangesResult = await commentController.commentingRangeProvider?.provideCommentingRanges(
                    document.document,
                    token
                );
                let ranges: { ranges: vscode.Range[]; fileComments: boolean } | undefined;
                if (Array.isArray(rangesResult)) {
                    ranges = { ranges: rangesResult, fileComments: false };
                } else if (rangesResult) {
                    ranges = {
                        ranges: rangesResult.ranges || [],
                        fileComments: rangesResult.enableFileComments || false
                    };
                } else {
                    ranges = rangesResult ?? undefined;
                }
                return ranges;
            }).then((ranges) => {
                let convertedResult: { ranges: IRange[]; fileComments: boolean } | undefined = undefined;
                if (ranges) {
                    convertedResult = {
                        ranges: ranges.ranges.map((x) => extHostTypeConverter.Range.from(x)),
                        fileComments: ranges.fileComments
                    };
                }
                return convertedResult;
            });
        }

        $toggleReaction(
            commentControllerHandle: number,
            threadHandle: number,
            uri: UriComponents,
            comment: languages.Comment,
            reaction: languages.CommentReaction
        ): Promise<void> {
            const commentController = this._commentControllers.get(commentControllerHandle);

            if (!commentController || !commentController.reactionHandler) {
                return Promise.resolve(undefined);
            }

            return asPromise(() => {
                const commentThread = commentController.getCommentThread(threadHandle);
                if (commentThread) {
                    const vscodeComment = commentThread.getCommentByUniqueId(comment.uniqueIdInThread);

                    if (commentController !== undefined && vscodeComment) {
                        if (commentController.reactionHandler) {
                            return commentController.reactionHandler(vscodeComment, convertFromReaction(reaction));
                        }
                    }
                }

                return Promise.resolve(undefined);
            });
        }
    }
    type CommentThreadModification = Partial<{
        range: vscode.Range;
        label: string | undefined;
        contextValue: string | undefined;
        comments: vscode.Comment[];
        collapsibleState: vscode.CommentThreadCollapsibleState;
        canReply: boolean | vscode.CommentAuthorInformation;
        state: vscode.CommentThreadState;
        isTemplate: boolean;
        applicability: vscode.CommentThreadApplicability;
    }>;

    class ExtHostCommentThread implements vscode.CommentThread2 {
        private static _handlePool: number = 0;
        readonly handle = ExtHostCommentThread._handlePool++;
        public commentHandle: number = 0;

        private modifications: CommentThreadModification = Object.create(null) as CommentThreadModification;

        set threadId(id: string) {
            this._id = id;
        }

        get threadId(): string {
            return this._id!;
        }

        get id(): string {
            return this._id!;
        }

        get resource(): vscode.Uri {
            return this._uri;
        }

        get uri(): vscode.Uri {
            return this._uri;
        }

        private readonly _onDidUpdateCommentThread = new Emitter<void>();
        readonly onDidUpdateCommentThread = this._onDidUpdateCommentThread.event;

        set range(range: vscode.Range | undefined) {
            if (
                (range === undefined) !== (this._range === undefined) ||
                !range ||
                !this._range ||
                !range.isEqual(this._range)
            ) {
                this._range = range;
                this.modifications.range = range;
                this._onDidUpdateCommentThread.fire();
            }
        }

        get range(): vscode.Range | undefined {
            return this._range;
        }

        private _canReply: boolean | vscode.CommentAuthorInformation = true;

        set canReply(state: boolean | vscode.CommentAuthorInformation) {
            if (this._canReply !== state) {
                this._canReply = state;
                this.modifications.canReply = state;
                this._onDidUpdateCommentThread.fire();
            }
        }
        get canReply() {
            return this._canReply;
        }

        private _label: string | undefined;

        get label(): string | undefined {
            return this._label;
        }

        set label(label: string | undefined) {
            this._label = label;
            this.modifications.label = label;
            this._onDidUpdateCommentThread.fire();
        }

        private _contextValue: string | undefined;

        get contextValue(): string | undefined {
            return this._contextValue;
        }

        set contextValue(context: string | undefined) {
            this._contextValue = context;
            this.modifications.contextValue = context;
            this._onDidUpdateCommentThread.fire();
        }

        get comments(): vscode.Comment[] {
            return this._comments;
        }

        set comments(newComments: vscode.Comment[]) {
            this._comments = newComments;
            this.modifications.comments = newComments;
            this._onDidUpdateCommentThread.fire();
        }

        private _collapseState?: vscode.CommentThreadCollapsibleState;

        get collapsibleState(): vscode.CommentThreadCollapsibleState {
            return this._collapseState!;
        }

        set collapsibleState(newState: vscode.CommentThreadCollapsibleState) {
            if (this._collapseState === newState) {
                return;
            }
            this._collapseState = newState;
            this.modifications.collapsibleState = newState;
            this._onDidUpdateCommentThread.fire();
        }

        private _state?:
            | vscode.CommentThreadState
            | { resolved?: vscode.CommentThreadState; applicability?: vscode.CommentThreadApplicability };

        get state():
            | vscode.CommentThreadState
            | { resolved?: vscode.CommentThreadState; applicability?: vscode.CommentThreadApplicability }
            | undefined {
            return this._state!;
        }

        set state(
            newState:
                | vscode.CommentThreadState
                | { resolved?: vscode.CommentThreadState; applicability?: vscode.CommentThreadApplicability }
        ) {
            this._state = newState;
            if (typeof newState === 'object') {
                checkProposedApiEnabled(this.extensionDescription, 'commentThreadApplicability');
                this.modifications.state = newState.resolved;
                this.modifications.applicability = newState.applicability;
            } else {
                this.modifications.state = newState;
            }
            this._onDidUpdateCommentThread.fire();
        }

        private _localDisposables: types.Disposable[];

        private _isDiposed: boolean;

        public get isDisposed(): boolean {
            return this._isDiposed;
        }

        private _commentsMap: Map<vscode.Comment, number> = new Map<vscode.Comment, number>();

        private readonly _acceptInputDisposables = new MutableDisposable<DisposableStore>();

        readonly value: vscode.CommentThread2;

        constructor(
            commentControllerId: string,
            private _commentControllerHandle: number,
            private _id: string | undefined,
            private _uri: vscode.Uri,
            private _range: vscode.Range | undefined,
            private _comments: vscode.Comment[],
            public readonly extensionDescription: IExtensionDescription,
            private _isTemplate: boolean,
            onDidDispose: () => void,
            editorId?: string
        ) {
            this._acceptInputDisposables.value = new DisposableStore();

            if (this._id === undefined) {
                this._id = `${commentControllerId}.${this.handle}`;
            }

            proxy
                .$createCommentThread(
                    _commentControllerHandle,
                    this.handle,
                    this._id,
                    this._uri,
                    extHostTypeConverter.Range.from(this._range),
                    this._comments.map((cmt) =>
                        convertToDTOComment(this, cmt, this._commentsMap, this.extensionDescription)
                    ),
                    extensionDescription.identifier,
                    this._isTemplate,
                    editorId
                )
                ?.catch(onUnexpectedError);

            this._localDisposables = [new types.Disposable(onDidDispose)];
            this._isDiposed = false;

            this._localDisposables.push(
                this.onDidUpdateCommentThread(() => {
                    this.eventuallyUpdateCommentThread();
                })
            );

            this._localDisposables.push({
                dispose: () => {
                    proxy.$deleteCommentThread(_commentControllerHandle, this.handle)?.catch(onUnexpectedError);
                }
            });

            const createValue = (owner: this): typeof this.value => ({
                get uri() {
                    return owner.uri;
                },
                get range() {
                    return owner.range;
                },
                set range(value: vscode.Range | undefined) {
                    owner.range = value;
                },
                get comments() {
                    return owner.comments;
                },
                set comments(value: vscode.Comment[]) {
                    owner.comments = value;
                },
                get collapsibleState() {
                    return owner.collapsibleState;
                },
                set collapsibleState(value: vscode.CommentThreadCollapsibleState) {
                    owner.collapsibleState = value;
                },
                get canReply() {
                    return owner.canReply;
                },
                set canReply(state: boolean | vscode.CommentAuthorInformation) {
                    owner.canReply = state;
                },
                get contextValue() {
                    return owner.contextValue;
                },
                set contextValue(value: string | undefined) {
                    owner.contextValue = value;
                },
                get label() {
                    return owner.label;
                },
                set label(value: string | undefined) {
                    owner.label = value;
                },
                get state():
                    | vscode.CommentThreadState
                    | { resolved?: vscode.CommentThreadState; applicability?: vscode.CommentThreadApplicability }
                    | undefined {
                    return owner.state;
                },
                set state(
                    value:
                        | vscode.CommentThreadState
                        | { resolved?: vscode.CommentThreadState; applicability?: vscode.CommentThreadApplicability }
                ) {
                    owner.state = value;
                },
                reveal: (
                    comment?: vscode.Comment | vscode.CommentThreadRevealOptions,
                    options?: vscode.CommentThreadRevealOptions
                ) => owner.reveal(comment, options),
                hide: () => owner.hide(),
                dispose: () => {
                    owner.dispose();
                }
            });
            this.value = createValue(this);
        }

        private updateIsTemplate() {
            if (this._isTemplate) {
                this._isTemplate = false;
                this.modifications.isTemplate = false;
            }
        }

        @debounce(100)
        eventuallyUpdateCommentThread(): void {
            if (this._isDiposed) {
                return;
            }
            this.updateIsTemplate();

            if (!this._acceptInputDisposables.value) {
                this._acceptInputDisposables.value = new DisposableStore();
            }

            const modified = (value: keyof CommentThreadModification): boolean =>
                Object.prototype.hasOwnProperty.call(this.modifications, value);

            const formattedModifications: CommentThreadChanges = {};
            if (modified('range')) {
                formattedModifications.range = extHostTypeConverter.Range.from(this._range);
            }
            if (modified('label')) {
                formattedModifications.label = this.label;
            }
            if (modified('contextValue')) {
                /*
                 * null -> cleared contextValue
                 * undefined -> no change
                 */
                formattedModifications.contextValue = this.contextValue ?? null;
            }
            if (modified('comments')) {
                formattedModifications.comments = this._comments.map((cmt) =>
                    convertToDTOComment(this, cmt, this._commentsMap, this.extensionDescription)
                );
            }
            if (modified('collapsibleState')) {
                formattedModifications.collapseState = convertToCollapsibleState(this._collapseState);
            }
            if (modified('canReply')) {
                formattedModifications.canReply = this.canReply;
            }
            if (modified('state')) {
                formattedModifications.state = convertToState(this._state);
            }
            if (modified('applicability')) {
                formattedModifications.applicability = convertToRelevance(this._state);
            }
            if (modified('isTemplate')) {
                formattedModifications.isTemplate = this._isTemplate;
            }
            this.modifications = {};

            proxy
                .$updateCommentThread(
                    this._commentControllerHandle,
                    this.handle,
                    this._id!,
                    this._uri,
                    formattedModifications
                )
                ?.catch(onUnexpectedError);
        }

        getCommentByUniqueId(uniqueId: number): vscode.Comment | undefined {
            for (const key of this._commentsMap) {
                const comment = key[0];
                const id = key[1];
                if (uniqueId === id) {
                    return comment;
                }
            }

            return undefined;
        }

        async reveal(
            commentOrOptions?: vscode.Comment | vscode.CommentThreadRevealOptions,
            options?: vscode.CommentThreadRevealOptions
        ): Promise<void> {
            checkProposedApiEnabled(this.extensionDescription, 'commentReveal');
            let comment: vscode.Comment | undefined;
            if (commentOrOptions && (commentOrOptions as vscode.Comment).body !== undefined) {
                comment = commentOrOptions as vscode.Comment;
            } else {
                options = options ?? (commentOrOptions as vscode.CommentThreadRevealOptions);
            }
            let commentToReveal = comment ? this._commentsMap.get(comment) : undefined;
            commentToReveal ??= this._commentsMap.get(this._comments[0])!;
            let preserveFocus: boolean = true;
            let focusReply: boolean = false;
            const focus: types.CommentThreadFocus | undefined = options?.focus;
            if (focus === types.CommentThreadFocus.Reply) {
                focusReply = true;
                preserveFocus = false;
            } else if (focus === types.CommentThreadFocus.Comment) {
                preserveFocus = false;
            }
            return proxy.$revealCommentThread(this._commentControllerHandle, this.handle, commentToReveal, {
                preserveFocus,
                focusReply
            });
        }

        async hide(): Promise<void> {
            return proxy.$hideCommentThread(this._commentControllerHandle, this.handle);
        }

        dispose() {
            if (this._isDiposed) {
                return;
            }
            this._isDiposed = true;
            this._acceptInputDisposables.dispose();
            this._onDidUpdateCommentThread.dispose();
            this._localDisposables.forEach((disposable) => disposable.dispose());
        }
    }

    type ReactionHandler = (comment: vscode.Comment, reaction: vscode.CommentReaction) => Promise<void>;

    class ExtHostCommentController {
        get id(): string {
            return this._id;
        }

        get label(): string {
            return this._label;
        }

        public get handle(): number {
            return this._handle;
        }

        private _threads: Map<number, ExtHostCommentThread> = new Map<number, ExtHostCommentThread>();

        private _commentingRangeProvider?: vscode.CommentingRangeProvider;
        get commentingRangeProvider(): vscode.CommentingRangeProvider | undefined {
            return this._commentingRangeProvider;
        }

        set commentingRangeProvider(provider: vscode.CommentingRangeProvider | undefined) {
            this._commentingRangeProvider = provider;
            if (provider?.resourceHints) {
                checkProposedApiEnabled(this._extension, 'commentingRangeHint');
            }
            proxy.$updateCommentingRanges(this.handle, provider?.resourceHints)?.catch(onUnexpectedError);
        }

        private _reactionHandler?: ReactionHandler;

        get reactionHandler(): ReactionHandler | undefined {
            return this._reactionHandler;
        }

        set reactionHandler(handler: ReactionHandler | undefined) {
            this._reactionHandler = handler;

            proxy
                .$updateCommentControllerFeatures(this.handle, { reactionHandler: !!handler })
                ?.catch(onUnexpectedError);
        }

        private _options: languages.CommentOptions | undefined;

        get options() {
            return this._options;
        }

        set options(options: languages.CommentOptions | undefined) {
            this._options = options;

            proxy.$updateCommentControllerFeatures(this.handle, { options: this._options })?.catch(onUnexpectedError);
        }

        private _activeComment: vscode.Comment | undefined;

        get activeComment(): vscode.Comment | undefined {
            checkProposedApiEnabled(this._extension, 'activeComment');
            return this._activeComment;
        }

        private _activeThread: ExtHostCommentThread | undefined;

        get activeCommentThread(): vscode.CommentThread2 | undefined {
            checkProposedApiEnabled(this._extension, 'activeComment');
            return this._activeThread?.value;
        }

        private _localDisposables: types.Disposable[];
        readonly value: vscode.CommentController;

        constructor(
            private _extension: IExtensionDescription,
            private _handle: number,
            private _id: string,
            private _label: string,
            onDidDispose: () => void
        ) {
            proxy
                .$registerCommentController(this.handle, _id, _label, this._extension.identifier.value)
                ?.catch(onUnexpectedError);

            const createValue = (owner: this): typeof this.value => ({
                id: owner.id,
                label: owner.label,
                get options() {
                    return owner.options;
                },
                set options(options: vscode.CommentOptions | undefined) {
                    owner.options = options;
                },
                get commentingRangeProvider(): vscode.CommentingRangeProvider | undefined {
                    return owner.commentingRangeProvider;
                },
                set commentingRangeProvider(commentingRangeProvider: vscode.CommentingRangeProvider | undefined) {
                    owner.commentingRangeProvider = commentingRangeProvider;
                },
                get reactionHandler(): ReactionHandler | undefined {
                    return owner.reactionHandler;
                },
                set reactionHandler(handler: ReactionHandler | undefined) {
                    owner.reactionHandler = handler;
                },
                // get activeComment(): vscode.Comment | undefined { return owner.activeComment; },
                get activeCommentThread(): vscode.CommentThread | undefined {
                    return owner.activeCommentThread as vscode.CommentThread | undefined;
                },
                createCommentThread(
                    uri: vscode.Uri,
                    range: vscode.Range | undefined,
                    comments: vscode.Comment[]
                ): vscode.CommentThread {
                    return owner.createCommentThread(uri, range, comments).value as vscode.CommentThread;
                },
                dispose: () => {
                    owner.dispose();
                }
            });
            this.value = Object.freeze(createValue(this));

            this._localDisposables = [];
            this._localDisposables.push({
                dispose: () => {
                    proxy.$unregisterCommentController(this.handle)?.catch(onUnexpectedError);
                }
            });
            this._localDisposables.push({ dispose: onDidDispose });
        }

        createCommentThread(
            resource: vscode.Uri,
            range: vscode.Range | undefined,
            comments: vscode.Comment[]
        ): ExtHostCommentThread {
            const commentThread = new ExtHostCommentThread(
                this.id,
                this.handle,
                undefined,
                resource,
                range,
                comments,
                this._extension,
                false,
                () => {
                    this._threads.delete(commentThread.handle);
                }
            );
            this._threads.set(commentThread.handle, commentThread);
            return commentThread;
        }

        $setActiveComment(commentInfo: { commentThreadHandle: number; uniqueIdInThread?: number } | undefined) {
            if (!commentInfo) {
                this._activeComment = undefined;
                this._activeThread = undefined;
                return;
            }
            const thread = this._threads.get(commentInfo.commentThreadHandle);
            if (thread) {
                this._activeComment = commentInfo.uniqueIdInThread
                    ? thread.getCommentByUniqueId(commentInfo.uniqueIdInThread)
                    : undefined;
                this._activeThread = thread;
            }
        }

        $createCommentThreadTemplate(
            uriComponents: UriComponents,
            range: IRange | undefined,
            editorId?: string
        ): ExtHostCommentThread {
            const commentThread = new ExtHostCommentThread(
                this.id,
                this.handle,
                undefined,
                URI.revive(uriComponents),
                extHostTypeConverter.Range.to(range),
                [],
                this._extension,
                true,
                () => {
                    this._threads.delete(commentThread.handle);
                },
                editorId
            );
            commentThread.collapsibleState = languages.CommentThreadCollapsibleState.Expanded;
            this._threads.set(commentThread.handle, commentThread);
            return commentThread;
        }

        $updateCommentThreadTemplate(threadHandle: number, range: IRange): void {
            const thread = this._threads.get(threadHandle);
            if (thread) {
                thread.range = extHostTypeConverter.Range.to(range);
            }
        }

        $updateCommentThread(threadHandle: number, changes: CommentThreadChanges): void {
            const thread = this._threads.get(threadHandle);
            if (!thread) {
                return;
            }

            const modified = (value: keyof CommentThreadChanges): boolean =>
                Object.prototype.hasOwnProperty.call(changes, value);

            if (modified('collapseState')) {
                thread.collapsibleState = convertToCollapsibleState(changes.collapseState);
            }
        }

        $deleteCommentThread(threadHandle: number): void {
            const thread = this._threads.get(threadHandle);

            thread?.dispose();

            this._threads.delete(threadHandle);
        }

        getCommentThread(handle: number): ExtHostCommentThread | undefined {
            return this._threads.get(handle);
        }

        dispose(): void {
            this._threads.forEach((value) => {
                value.dispose();
            });

            this._localDisposables.forEach((disposable) => disposable.dispose());
        }
    }

    function convertToDTOComment(
        thread: ExtHostCommentThread,
        vscodeComment: vscode.Comment,
        commentsMap: Map<vscode.Comment, number>,
        extension: IExtensionDescription
    ): CommentChanges {
        let commentUniqueId = commentsMap.get(vscodeComment)!;
        if (!commentUniqueId) {
            commentUniqueId = ++thread.commentHandle;
            commentsMap.set(vscodeComment, commentUniqueId);
        }

        if (vscodeComment.state !== undefined) {
            checkProposedApiEnabled(extension, 'commentsDraftState');
        }

        if (vscodeComment.reactions?.some((reaction) => reaction.reactors !== undefined)) {
            checkProposedApiEnabled(extension, 'commentReactor');
        }

        return {
            mode: vscodeComment.mode,
            contextValue: vscodeComment.contextValue,
            uniqueIdInThread: commentUniqueId,
            body:
                typeof vscodeComment.body === 'string'
                    ? vscodeComment.body
                    : extHostTypeConverter.MarkdownString.from(vscodeComment.body),
            userName: vscodeComment.author.name,
            userIconPath: vscodeComment.author.iconPath,
            label: vscodeComment.label,
            commentReactions: vscodeComment.reactions
                ? vscodeComment.reactions.map((reaction) => convertToReaction(reaction))
                : undefined,
            state: vscodeComment.state,
            timestamp: vscodeComment.timestamp?.toJSON()
        };
    }

    function convertToReaction(reaction: vscode.CommentReaction): languages.CommentReaction {
        return {
            label: reaction.label,
            iconPath: reaction.iconPath ? extHostTypeConverter.pathOrURIToURI(reaction.iconPath) : undefined,
            count: reaction.count,
            hasReacted: reaction.authorHasReacted,
            reactors: (reaction.reactors && reaction.reactors.length > 0 && typeof reaction.reactors[0] !== 'string'
                ? (reaction.reactors as languages.CommentAuthorInformation[]).map((reactor) => reactor.name)
                : reaction.reactors) as string[]
        };
    }

    function convertFromReaction(reaction: languages.CommentReaction): vscode.CommentReaction {
        return {
            label: reaction.label || '',
            count: reaction.count || 0,
            iconPath: reaction.iconPath ? URI.revive(reaction.iconPath) : '',
            authorHasReacted: reaction.hasReacted || false,
            reactors: reaction.reactors?.map((reactor) => ({ name: reactor }))
        };
    }

    function convertToCollapsibleState(
        kind: types.CommentThreadCollapsibleState | undefined
    ): languages.CommentThreadCollapsibleState {
        if (kind !== undefined) {
            switch (kind) {
                case types.CommentThreadCollapsibleState.Expanded:
                    return languages.CommentThreadCollapsibleState.Expanded;
                case types.CommentThreadCollapsibleState.Collapsed:
                    return languages.CommentThreadCollapsibleState.Collapsed;
            }
        }
        return languages.CommentThreadCollapsibleState.Collapsed;
    }

    function convertToState(
        kind:
            | vscode.CommentThreadState
            | { resolved?: vscode.CommentThreadState; applicability?: vscode.CommentThreadApplicability }
            | undefined
    ): languages.CommentThreadState {
        let resolvedKind: types.CommentThreadState | undefined;
        if (typeof kind === 'object') {
            resolvedKind = kind.resolved;
        } else {
            resolvedKind = kind;
        }

        if (resolvedKind !== undefined) {
            switch (resolvedKind) {
                case types.CommentThreadState.Unresolved:
                    return languages.CommentThreadState.Unresolved;
                case types.CommentThreadState.Resolved:
                    return languages.CommentThreadState.Resolved;
            }
        }
        return languages.CommentThreadState.Unresolved;
    }

    function convertToRelevance(
        kind:
            | vscode.CommentThreadState
            | { resolved?: vscode.CommentThreadState; applicability?: vscode.CommentThreadApplicability }
            | undefined
    ): languages.CommentThreadApplicability {
        let applicabilityKind: types.CommentThreadApplicability | undefined = undefined;
        if (typeof kind === 'object') {
            applicabilityKind = kind.applicability;
        }

        if (applicabilityKind !== undefined) {
            switch (applicabilityKind) {
                case types.CommentThreadApplicability.Current:
                    return languages.CommentThreadApplicability.Current;
                case types.CommentThreadApplicability.Outdated:
                    return languages.CommentThreadApplicability.Outdated;
            }
        }
        return languages.CommentThreadApplicability.Current;
    }

    return new ExtHostCommentsImpl();
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Dimension } from '@vswork/core/browser/dom.js';
import { CodeWindow } from '@vswork/core/browser/window.js';
import { Event } from '@vswork/core/common/event.js';
import { URI } from '@vswork/core/common/uri.js';
import { ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import { createDecorator, ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';

import { INotebookEditor, INotebookEditorCreationOptions } from '@/vs/workbench/contrib/notebook/browser/notebookBrowser.js';
import { NotebookEditorWidget } from '@/vs/workbench/contrib/notebook/browser/notebookEditorWidget.js';

export const INotebookEditorService = createDecorator<INotebookEditorService>('INotebookEditorWidgetService');

export interface IBorrowValue<T> {
    readonly value: T | undefined;
}

export interface INotebookEditorService {
    _serviceBrand: undefined;

    retrieveWidget(
        accessor: ServicesAccessor,
        groupId: number,
        input: { resource: URI; typeId: string },
        creationOptions?: INotebookEditorCreationOptions,
        dimension?: Dimension,
        codeWindow?: CodeWindow
    ): IBorrowValue<INotebookEditor>;

    retrieveExistingWidgetFromURI(resource: URI): IBorrowValue<NotebookEditorWidget> | undefined;
    retrieveAllExistingWidgets(): IBorrowValue<NotebookEditorWidget>[];
    readonly onDidAddNotebookEditor: Event<INotebookEditor>;
    readonly onDidRemoveNotebookEditor: Event<INotebookEditor>;
    addNotebookEditor(editor: INotebookEditor): void;
    removeNotebookEditor(editor: INotebookEditor): void;
    getNotebookEditor(editorId: string): INotebookEditor | undefined;
    listNotebookEditors(): readonly INotebookEditor[];
    getNotebookForPossibleCell(editor: ICodeEditor): INotebookEditor | undefined;
    updateReplContextKey(uri: string): void;
}

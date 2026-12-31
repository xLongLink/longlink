/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ITextSearchMatch } from '../../../../services/search/common/search.js';
import { ICellViewModel } from '../../../notebook/browser/notebookBrowser.js';
import { NotebookEditorWidget } from '../../../notebook/browser/notebookEditorWidget.js';
import { INotebookCellMatchNoModel } from '../../common/searchNotebookHelpers.js';
import {
    hasSearchMethod,
    ISearchTreeFileMatch,
    ISearchTreeMatch,
    isSearchTreeFileMatch
} from '../searchTreeModel/searchTreeCommon.js';
import { INotebookCellMatchWithModel } from './searchNotebookHelpers.js';

export interface INotebookFileInstanceMatch extends ISearchTreeFileMatch {
    bindNotebookEditorWidget(editor: NotebookEditorWidget): void;
    updateMatchesForEditorWidget(): Promise<void>;
    unbindNotebookEditorWidget(editor: NotebookEditorWidget): void;
    updateNotebookHighlights(): void;
    getCellMatch(cellID: string): ICellMatch | undefined;
    addCellMatch(rawCell: INotebookCellMatchNoModel | INotebookCellMatchWithModel): void;
    showMatch(match: IMatchInNotebook): Promise<void>;
    cellMatches(): ICellMatch[];
}

export function isNotebookFileMatch(obj: unknown): obj is INotebookFileInstanceMatch {
    return (
        hasSearchMethod(obj, 'bindNotebookEditorWidget') &&
        hasSearchMethod(obj, 'updateMatchesForEditorWidget') &&
        hasSearchMethod(obj, 'unbindNotebookEditorWidget') &&
        hasSearchMethod(obj, 'updateNotebookHighlights') &&
        isSearchTreeFileMatch(obj)
    );
}

export interface IMatchInNotebook extends ISearchTreeMatch {
    parent(): INotebookFileInstanceMatch;
    cellParent: ICellMatch;
    isWebviewMatch(): boolean;
    cellIndex: number;
    webviewIndex: number | undefined;
    cell: ICellViewModel | undefined;
}
export function isIMatchInNotebook(obj: unknown): obj is IMatchInNotebook {
    return (
        hasSearchMethod(obj, 'parent') &&
        'cellParent' in obj &&
        typeof obj.cellParent === 'object' &&
        hasSearchMethod(obj, 'isWebviewMatch') &&
        'cellIndex' in obj &&
        typeof obj.cellIndex === 'number' &&
        (!('webviewIndex' in obj) || typeof obj.webviewIndex === 'number' || obj.webviewIndex === undefined) &&
        (!('cell' in obj) || typeof obj.cell === 'object' || obj.cell === undefined)
    );
}

export interface ICellMatch {
    hasCellViewModel(): boolean;
    context: Map<number, string>;
    matches(): IMatchInNotebook[];
    contentMatches: IMatchInNotebook[];
    webviewMatches: IMatchInNotebook[];
    remove(matches: IMatchInNotebook | IMatchInNotebook[]): void;
    clearAllMatches(): void;
    addContentMatches(textSearchMatches: ITextSearchMatch[]): void;
    addContext(textSearchMatches: ITextSearchMatch[]): void;
    addWebviewMatches(textSearchMatches: ITextSearchMatch[]): void;
    setCellModel(cell: ICellViewModel): void;
    parent: INotebookFileInstanceMatch;
    id: string;
    cellIndex: number;
    cell: ICellViewModel | undefined;
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '@vswork/core/common/uri.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { FindMatch } from '@vswork/editor/common/model.js';

import { IFileMatch, ITextSearchMatch, TextSearchMatch } from '@/vs/workbench/services/search/common/search.js';
import { CellWebviewFindMatch, ICellViewModel } from '@/vs/workbench/contrib/notebook/browser/notebookBrowser.js';
import {
    genericCellMatchesToTextSearchMatches,
    INotebookCellMatchNoModel,
    INotebookFileMatchNoModel,
    rawCellPrefix
} from '@/vs/workbench/contrib/search/common/searchNotebookHelpers.js';

export type INotebookCellMatch = INotebookCellMatchWithModel | INotebookCellMatchNoModel;
export type INotebookFileMatch = INotebookFileMatchWithModel | INotebookFileMatchNoModel;

export function getIDFromINotebookCellMatch(match: INotebookCellMatch): string {
    if (isINotebookCellMatchWithModel(match)) {
        return match.cell.id;
    } else {
        return `${rawCellPrefix}${match.index}`;
    }
}
export interface INotebookFileMatchWithModel extends IFileMatch {
    cellResults: INotebookCellMatchWithModel[];
}

export interface INotebookCellMatchWithModel extends INotebookCellMatchNoModel<URI> {
    cell: ICellViewModel;
}

export function isINotebookFileMatchWithModel(object: unknown): object is INotebookFileMatchWithModel {
    return (
        typeof object === 'object' &&
        object !== null &&
        'cellResults' in object &&
        object.cellResults instanceof Array &&
        object.cellResults.every(isINotebookCellMatchWithModel)
    );
}

export function isINotebookCellMatchWithModel(object: unknown): object is INotebookCellMatchWithModel {
    return typeof object === 'object' && object !== null && 'cell' in object;
}

export function contentMatchesToTextSearchMatches(
    contentMatches: FindMatch[],
    cell: ICellViewModel
): ITextSearchMatch[] {
    return genericCellMatchesToTextSearchMatches(contentMatches, cell.textBuffer);
}

export function webviewMatchesToTextSearchMatches(webviewMatches: CellWebviewFindMatch[]): ITextSearchMatch[] {
    return webviewMatches
        .map((rawMatch) =>
            rawMatch.searchPreviewInfo
                ? new TextSearchMatch(
                      rawMatch.searchPreviewInfo.line,
                      new Range(0, rawMatch.searchPreviewInfo.range.start, 0, rawMatch.searchPreviewInfo.range.end),
                      undefined,
                      rawMatch.index
                  )
                : undefined
        )
        .filter((e): e is TextSearchMatch => !!e);
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Range } from '@vswork/editor/common/core/range.js';

import { hasSearchMethod, ISearchTreeFileMatch } from '@/vs/workbench/contrib/search/browser/searchTreeModel/searchTreeCommon.js';

export interface ISearchTreeAIFileMatch extends ISearchTreeFileMatch {
    getFullRange(): Range | undefined;
    readonly rank: number;
}

export function isSearchTreeAIFileMatch(obj: unknown): obj is ISearchTreeAIFileMatch {
    return hasSearchMethod(obj, 'getFullRange') && obj.getFullRange() instanceof Range;
}

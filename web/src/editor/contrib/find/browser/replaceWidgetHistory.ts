/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { WidgetHistory } from '@/editor/contrib/find/browser/findWidgetSearchHistory.js';
import { IStorageService } from '@/platform/storage/common/storage.js';

export class ReplaceWidgetHistory extends WidgetHistory {
    static readonly FIND_HISTORY_KEY = 'workbench.replace.history';
    static readonly getOrCreate = this.cache(ReplaceWidgetHistory);

    constructor(@IStorageService storageService: IStorageService) {
        super(storageService, ReplaceWidgetHistory.FIND_HISTORY_KEY);
    }
}

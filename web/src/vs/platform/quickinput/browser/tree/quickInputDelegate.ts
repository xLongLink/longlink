/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IListVirtualDelegate } from '@vswork/ui/base/list/list.js';

import { IQuickTreeItem } from '@/vs/platform/quickinput/common/quickInput.js';
import { QuickInputTreeRenderer } from '@/vs/platform/quickinput/browser/tree/quickInputTreeRenderer.js';

/**
 * Delegate for QuickInputTree that provides height and template information.
 */
export class QuickInputTreeDelegate<T extends IQuickTreeItem> implements IListVirtualDelegate<T> {
    constructor(private readonly minimumItemHeight = 0) {}

    getHeight(_element: T): number {
        return Math.max(22, this.minimumItemHeight);
    }

    getTemplateId(_element: T): string {
        return QuickInputTreeRenderer.ID;
    }
}

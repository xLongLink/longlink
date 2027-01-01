/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Table } from '@vswork/ui/base/table/tableWidget.js';
import { localize } from '@vswork/core/nls.js';
import { Action2 } from '@vswork/platform/actions/common/actions.js';
import { IInstantiationService, ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { IListService, WorkbenchListFocusContextKey } from '@vswork/platform/list/browser/listService.js';

import { TableColumnResizeQuickPick } from '@/vs/workbench/contrib/list/browser/tableColumnResizeQuickPick.js';

export class ListResizeColumnAction extends Action2 {
    constructor() {
        super({
            id: 'list.resizeColumn',
            title: { value: localize('list.resizeColumn', 'Resize Column'), original: 'Resize Column' },
            category: { value: localize('list', 'List'), original: 'List' },
            precondition: WorkbenchListFocusContextKey,
            f1: true
        });
    }

    async run(accessor: ServicesAccessor): Promise<void> {
        const listService = accessor.get(IListService);
        const instantiationService = accessor.get(IInstantiationService);

        const list = listService.lastFocusedList;
        if (list instanceof Table) {
            await instantiationService.createInstance(TableColumnResizeQuickPick, list).show();
        }
    }
}

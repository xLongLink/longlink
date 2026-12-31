/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IMenuService, MenuId, MenuRegistry } from '@vswork/platform/actions/common/actions.js';
import { MenuService } from '@vswork/platform/actions/common/menuService.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { ContextKeyService } from '@vswork/platform/contextkey/browser/contextKeyService.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';

import {
    IPortsTableCell,
    IPortsTableCellTemplateData,
    PortsTableCellRenderer
} from '../../../../../../src/vs/workbench/contrib/remote/browser/portsTable.js';
import { workbenchInstantiationService } from '../../../browser/workbenchTestServices.js';

interface ITestPort {
    readonly port: number;
    readonly closeable: boolean;
}

suite('PortsTableCellRenderer', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('shows the inline actions that apply to each row, and runs them with that row', () => {
        const menuId = new MenuId('PortsTableTestInline');
        const commandId = 'portsTableTest.stop';
        store.add(
            MenuRegistry.appendMenuItem(menuId, {
                command: { id: commandId, title: 'Stop', icon: Codicon.close },
                when: ContextKeyExpr.equals('portsTableTest.closeable', true)
            })
        );

        const executed: unknown[][] = [];
        const instantiationService = workbenchInstantiationService(
            { contextKeyService: () => store.add(new ContextKeyService(new TestConfigurationService())) },
            store
        );
        instantiationService.stub(ICommandService, {
            executeCommand: (id: string, ...args: unknown[]) =>
                asPromise(() => {
                    executed.push([id, ...args]);
                    return undefined;
                })
        });
        instantiationService.stub(IMenuService, store.add(instantiationService.createInstance(MenuService)));

        const renderer = instantiationService.createInstance(PortsTableCellRenderer<ITestPort>, {
            getContextKeys: (row) => [['portsTableTest.closeable', row.closeable]],
            getActionContext: (row) => ({ port: row.port })
        });
        const template = renderer.renderTemplate(document.createElement('div'));
        store.add({ dispose: () => renderer.disposeTemplate(template) });

        const cell = (row: ITestPort): IPortsTableCell<ITestPort> => ({
            row,
            label: `http://localhost:${row.port}`,
            tooltip: '',
            menuId,
            link: true
        });
        const describe = (data: IPortsTableCellTemplateData) => ({
            label: data.label.element.textContent,
            link: data.label.element.classList.contains('ports-view-actionbar-cell-localaddress'),
            actions: data.actionBar.viewItems.length
        });

        renderer.renderElement(cell({ port: 3000, closeable: true }), 0, template);
        const closeable = describe(template);
        template.container.querySelector<HTMLElement>('.action-item')?.click();

        renderer.renderElement(cell({ port: 5173, closeable: false }), 1, template);
        const notCloseable = describe(template);

        assert.deepStrictEqual(
            { closeable, notCloseable, executed },
            {
                closeable: { label: 'http://localhost:3000', link: true, actions: 1 },
                notCloseable: { label: 'http://localhost:5173', link: true, actions: 0 },
                executed: [[commandId, { port: 3000 }]]
            }
        );
    });
});

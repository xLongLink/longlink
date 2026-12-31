/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ILogService } from '@vswork/platform/log/common/log.js';

import { MainThreadNotebooks } from '../../../../../src/vs/workbench/api/browser/mainThreadNotebook.js';
import { ExtHostNotebookShape } from '../../../../../src/vs/workbench/api/common/extHost.protocol.js';
import { INotebookCellStatusBarService } from '../../../../../src/vs/workbench/contrib/notebook/common/notebookCellStatusBarService.js';
import { INotebookCellStatusBarItemProvider } from '../../../../../src/vs/workbench/contrib/notebook/common/notebookCommon.js';
import { INotebookService } from '../../../../../src/vs/workbench/contrib/notebook/common/notebookService.js';
import { mock } from '../../common/workbenchTestServices.js';
import { AnyCallRPCProtocol } from '../common/testRPCProtocol.js';

suite('MainThreadNotebooks', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('disposes and clears cell status bar provider registrations', async () => {
        let registrationDisposals = 0;
        const cellStatusBarService = new (class extends mock<INotebookCellStatusBarService>() {
            override registerCellStatusBarItemProvider(_provider: INotebookCellStatusBarItemProvider) {
                return { dispose: () => registrationDisposals++ };
            }
        })();
        const service = store.add(
            new MainThreadNotebooks(
                AnyCallRPCProtocol<ExtHostNotebookShape>(),
                new (class extends mock<INotebookService>() {})(),
                cellStatusBarService,
                new (class extends mock<ILogService>() {})()
            )
        );

        await service.$registerNotebookCellStatusBarItemProvider(1, undefined, '*');
        service.dispose();
        await service.$unregisterNotebookCellStatusBarItemProvider(1, undefined);

        assert.strictEqual(registrationDisposals, 1);
    });
});

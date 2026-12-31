/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { IListService } from '@vswork/platform/list/browser/listService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { REVEAL_IN_EXPLORER_COMMAND_ID } from '../../../../../../src/vs/workbench/contrib/files/browser/fileConstants.js';
import { IExplorerService } from '../../../../../../src/vs/workbench/contrib/files/browser/files.js';
import { ExplorerView } from '../../../../../../src/vs/workbench/contrib/files/browser/views/explorerView.js';
import { SESSIONS_FILES_VIEW_ID, VIEW_ID } from '../../../../../../src/vs/workbench/contrib/files/common/files.js';
import { IEditorService } from '../../../../../../src/vs/workbench/services/editor/common/editorService.js';
import { IViewsService } from '../../../../../../src/vs/workbench/services/views/common/viewsService.js';
import '../../../../../../src/vs/workbench/contrib/files/browser/fileCommands.js';

suite('Reveal in Explorer command', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    const resource = URI.file('/workspace/folder');

    function createServices(viewId: string, selectError?: Error) {
        const instantiation = store.add(new TestInstantiationService());
        const calls: object[] = [];
        const view = upcastPartial<ExplorerView>({
            autoReveal: true,
            setExpanded: (expanded) => {
                calls.push({ expanded });
                return true;
            },
            focus: () => {
                calls.push({ focus: true });
            }
        });
        instantiation.stub(
            IWorkspaceContextService,
            upcastPartial<IWorkspaceContextService>({ isInsideWorkspace: () => true })
        );
        instantiation.stub(IEditorService, upcastPartial<IEditorService>({}));
        instantiation.stub(IListService, upcastPartial<IListService>({}));
        instantiation.stub(
            IViewsService,
            upcastPartial<IViewsService>({
                openView: <T>(id: string, focus?: boolean) =>
                    asPromise(() => {
                        calls.push({ view: id, focus });
                        return view as T;
                    })
            })
        );
        instantiation.stub(
            IExplorerService,
            upcastPartial<IExplorerService>({
                getViewId: () => viewId,
                select: (uri, reveal) =>
                    asPromise(() => {
                        calls.push({ select: uri.toString(), reveal, autoReveal: view.autoReveal });
                        if (selectError) {
                            throw selectError;
                        }
                    })
            })
        );
        return { instantiation, calls, view };
    }

    for (const viewId of [VIEW_ID, SESSIONS_FILES_VIEW_ID]) {
        test(`reveals in the application's Explorer: ${viewId}`, async () => {
            const { instantiation, calls, view } = createServices(viewId);
            await instantiation.invokeFunction(
                CommandsRegistry.getCommand(REVEAL_IN_EXPLORER_COMMAND_ID)!.handler,
                resource
            );
            assert.deepStrictEqual(
                { calls, autoReveal: view.autoReveal },
                {
                    calls: [
                        { view: viewId, focus: false },
                        { expanded: true },
                        { select: resource.toString(), reveal: 'force', autoReveal: false },
                        { focus: true }
                    ],
                    autoReveal: true
                }
            );
        });
    }

    test('restores auto-reveal when selection fails', async () => {
        const error = new Error('Selection failed');
        const { instantiation, view } = createServices(SESSIONS_FILES_VIEW_ID, error);
        await assert.rejects(
            () =>
                asPromise(() =>
                    instantiation.invokeFunction(
                        CommandsRegistry.getCommand(REVEAL_IN_EXPLORER_COMMAND_ID)!.handler,
                        resource
                    )
                ),
            error
        );
        assert.strictEqual(view.autoReveal, true);
    });
});

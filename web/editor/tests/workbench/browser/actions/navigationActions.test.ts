/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Direction } from '@vswork/ui/base/grid/grid.js';
import { asPromise } from '@vswork/core/common/async.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { CommandsRegistry, ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { NAVIGATE_VIEW_COMMANDS } from '../../../../../src/vs/workbench/browser/actions/navigationActions.js';
import { ViewContainerLocation } from '../../../../../src/vs/workbench/common/views.js';
import { IEditorGroup, IEditorGroupsService } from '../../../../../src/vs/workbench/services/editor/common/editorGroupsService.js';
import { IWorkbenchLayoutService, Parts } from '../../../../../src/vs/workbench/services/layout/browser/layoutService.js';
import { IPaneCompositePartService } from '../../../../../src/vs/workbench/services/panecomposite/browser/panecomposite.js';

suite('Navigate to the view on the left or right', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    /**
     * Navigates from the focused part to its neighbor, in a window whose parts are, from left to right, `order`: the
     * parts that show. Records what gets focus.
     */
    async function navigate(
        order: readonly Parts[],
        focused: Parts,
        direction: Direction.Left | Direction.Right
    ): Promise<string[]> {
        const focusCalls: string[] = [];
        const instantiationService = disposables.add(new TestInstantiationService());
        instantiationService.stub(
            IContextKeyService,
            upcastPartial<IContextKeyService>({ contextMatchesRules: () => false })
        );
        instantiationService.stub(ICommandService, upcastPartial<ICommandService>({}));
        instantiationService.stub(
            IWorkbenchLayoutService,
            upcastPartial<IWorkbenchLayoutService>({
                hasFocus: (part) => part === focused,
                isVisible: (part) => order.includes(part),
                getVisibleNeighborPart: (part, neighborDirection) =>
                    order[order.indexOf(part) + (neighborDirection === Direction.Right ? 1 : -1)],
                focusPart: (part) => {
                    focusCalls.push(`focusPart ${part}`);
                }
            })
        );
        const group = (name: string) =>
            upcastPartial<IEditorGroup>({
                focus: () => {
                    focusCalls.push(`focus group ${name}`);
                }
            });
        instantiationService.stub(
            IEditorGroupsService,
            upcastPartial<IEditorGroupsService>({ activeGroup: group('active'), findGroup: () => undefined })
        );
        instantiationService.stub(
            IPaneCompositePartService,
            upcastPartial<IPaneCompositePartService>({
                getActivePaneComposite: () =>
                    ({ getId: () => 'viewlet' }) as ReturnType<IPaneCompositePartService['getActivePaneComposite']>,
                openPaneComposite: (id, location) =>
                    asPromise(() => {
                        focusCalls.push(`open ${location}`);
                        return undefined;
                    })
            })
        );
        const id = direction === Direction.Right ? NAVIGATE_VIEW_COMMANDS.right : NAVIGATE_VIEW_COMMANDS.left;
        await instantiationService.invokeFunction((accessor) => CommandsRegistry.getCommand(id)!.handler(accessor));
        return focusCalls;
    }

    test('moves between the sidebar and editor', async () => {
        const parts = [Parts.SIDEBAR_PART, Parts.EDITOR_PART];
        assert.deepStrictEqual(
            {
                partsSideBarRight: await navigate(parts, Parts.SIDEBAR_PART, Direction.Right),
                partsEditorLeft: await navigate(parts, Parts.EDITOR_PART, Direction.Left)
            },
            { partsSideBarRight: ['focus group active'], partsEditorLeft: [`open ${ViewContainerLocation.Sidebar}`] }
        );
    });
});

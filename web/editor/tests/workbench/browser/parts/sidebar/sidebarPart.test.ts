/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Orientation, Sash } from '@vswork/ui/base/sash/sash.js';
import { Event } from '@vswork/core/common/event.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { SidebarPart } from '../../../../../../src/vs/workbench/browser/parts/sidebar/sidebarPart.js';
import { IViewDescriptorService, ViewContainerLocation } from '../../../../../../src/vs/workbench/common/views.js';
import { IWorkbenchLayoutService, Position } from '../../../../../../src/vs/workbench/services/layout/browser/layoutService.js';
import { TestLayoutService, workbenchInstantiationService } from '../../workbenchTestServices.js';

class TestSidebarLayoutService extends TestLayoutService {
    sideBarPosition = Position.LEFT;

    override getSideBarPosition(): Position {
        return this.sideBarPosition;
    }
}

class TestViewDescriptorService extends mock<IViewDescriptorService>() {
    override readonly onDidChangeViewContainers = Event.None;
    override readonly onDidChangeContainerLocation = Event.None;

    override getDefaultViewContainer(_location: ViewContainerLocation) {
        return undefined;
    }

    override getViewContainersByLocation(_location: ViewContainerLocation) {
        return [];
    }
}

suite('SidebarPart', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('moves the primary side bar class to the inward boundary sash', () => {
        const instantiationService = workbenchInstantiationService(undefined, store);
        const layoutService = new TestSidebarLayoutService();
        instantiationService.stub(IWorkbenchLayoutService, layoutService);
        instantiationService.stub(IViewDescriptorService, new TestViewDescriptorService());

        const part = store.add(instantiationService.createInstance(SidebarPart));
        const container = document.createElement('div');
        const leftSash = store.add(
            new Sash(container, { getVerticalSashLeft: () => 0 }, { orientation: Orientation.VERTICAL })
        );
        const rightSash = store.add(
            new Sash(container, { getVerticalSashLeft: () => 0 }, { orientation: Orientation.VERTICAL })
        );
        const leftSashElement = container.children.item(0);
        const rightSashElement = container.children.item(1);
        const states: boolean[][] = [];
        const captureState = () =>
            states.push([
                leftSashElement?.classList.contains('primary-sidebar-sash') ?? false,
                rightSashElement?.classList.contains('primary-sidebar-sash') ?? false
            ]);

        part.setBoundarySashes({ left: leftSash, right: rightSash });
        captureState();

        layoutService.sideBarPosition = Position.RIGHT;
        part.setBoundarySashes({ left: leftSash, right: rightSash });
        captureState();

        part.dispose();
        captureState();

        assert.deepStrictEqual(states, [
            [false, true],
            [true, false],
            [false, false]
        ]);
    });
});

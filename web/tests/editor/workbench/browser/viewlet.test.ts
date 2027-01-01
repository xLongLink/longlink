/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { IBoundarySashes } from '@/ui/base/sash/sash.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/tests/editor/core/common/utils.js';
import { Registry } from '@/vs/platform/registry/common/platform.js';

import { PaneComposite } from '@/ui/workbench/panecomposite.js';
import { Extensions, PaneCompositeDescriptor, PaneCompositeRegistry } from '@/vs/workbench/browser/paneCompositeRegistry.js';

suite('Viewlets', () => {
    class TestViewlet extends PaneComposite {
        constructor() {
            super('id', null!, null!, null!, null!, null!, null!, null!);
        }

        override layout(_dimension: unknown): void {
            throw new Error('Method not implemented.');
        }

        override setBoundarySashes(_sashes: IBoundarySashes): void {
            throw new Error('Method not implemented.');
        }

        protected override createViewPaneContainer() {
            return null!;
        }
    }

    test('ViewletDescriptor API', function () {
        const d = PaneCompositeDescriptor.create(TestViewlet, 'id', 'name', 'class', 5);
        assert.strictEqual(d.id, 'id');
        assert.strictEqual(d.name, 'name');
        assert.strictEqual(d.cssClass, 'class');
        assert.strictEqual(d.order, 5);
    });

    test('Editor Aware ViewletDescriptor API', function () {
        let d = PaneCompositeDescriptor.create(TestViewlet, 'id', 'name', 'class', 5);
        assert.strictEqual(d.id, 'id');
        assert.strictEqual(d.name, 'name');

        d = PaneCompositeDescriptor.create(TestViewlet, 'id', 'name', 'class', 5);
        assert.strictEqual(d.id, 'id');
        assert.strictEqual(d.name, 'name');
    });

    test('Viewlet extension point and registration', function () {
        assert(typeof Registry.as<PaneCompositeRegistry>(Extensions.Viewlets).registerPaneComposite === 'function');
        assert(typeof Registry.as<PaneCompositeRegistry>(Extensions.Viewlets).getPaneComposite === 'function');
        assert(typeof Registry.as<PaneCompositeRegistry>(Extensions.Viewlets).getPaneComposites === 'function');

        const oldCount = Registry.as<PaneCompositeRegistry>(Extensions.Viewlets).getPaneComposites().length;
        const d = PaneCompositeDescriptor.create(TestViewlet, 'reg-test-id', 'name');
        Registry.as<PaneCompositeRegistry>(Extensions.Viewlets).registerPaneComposite(d);

        assert(d === Registry.as<PaneCompositeRegistry>(Extensions.Viewlets).getPaneComposite('reg-test-id'));
        assert.strictEqual(
            oldCount + 1,
            Registry.as<PaneCompositeRegistry>(Extensions.Viewlets).getPaneComposites().length
        );
    });

    ensureNoDisposablesAreLeakedInTestSuite();
});

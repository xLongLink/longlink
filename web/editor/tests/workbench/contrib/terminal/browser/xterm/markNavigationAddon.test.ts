/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { strictEqual } from 'assert';

import { importAMDNodeModule } from '@/vs/amdX.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/editor/tests/core/common/utils.js';
import { BufferMarkCapability } from '@/vs/platform/terminal/common/capabilities/bufferMarkCapability.js';
import { TerminalCapability } from '@/vs/platform/terminal/common/capabilities/capabilities.js';
import { TerminalCapabilityStore } from '@/vs/platform/terminal/common/capabilities/terminalCapabilityStore.js';
import { TestConfigurationService } from '@web/editor/tests/platform/configuration/common/testConfigurationService.js';
import { TestXtermLogger } from '@web/editor/tests/platform/terminal/common/terminalTestHelpers.js';
import type { IMarker, Terminal } from '@xterm/xterm';

import { MarkNavigationAddon } from '@/vs/workbench/contrib/terminal/browser/xterm/markNavigationAddon.js';
import { workbenchInstantiationService } from '@web/editor/tests/workbench/browser/workbenchTestServices.js';

class TestBufferMarkCapability extends BufferMarkCapability {
    markerIteratorCalls = 0;

    override markers(): IterableIterator<IMarker> {
        this.markerIteratorCalls++;
        if (this.markerIteratorCalls > 2) {
            throw new Error('Buffer mark iterator was requested repeatedly');
        }
        return super.markers();
    }
}

suite('MarkNavigationAddon', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('should consume buffer mark iterators when navigating', async () => {
        const TerminalCtor = (await importAMDNodeModule<typeof import('@xterm/xterm')>('@xterm/xterm', 'lib/xterm.js'))
            .Terminal;
        const terminal: Terminal = store.add(
            new TerminalCtor({ allowProposedApi: true, cols: 80, rows: 30, logger: TestXtermLogger })
        );
        const capabilities = store.add(new TerminalCapabilityStore());
        const markCapability = store.add(new TestBufferMarkCapability(terminal));
        markCapability.addMark();
        capabilities.add(TerminalCapability.BufferMarkDetection, markCapability);
        const instantiationService = workbenchInstantiationService(
            { configurationService: () => new TestConfigurationService() },
            store
        );
        const addon = store.add(instantiationService.createInstance(MarkNavigationAddon, capabilities));
        terminal.loadAddon(addon);

        addon.scrollToNextMark(undefined, undefined, false);

        strictEqual(markCapability.markerIteratorCalls, 2);
    });
});

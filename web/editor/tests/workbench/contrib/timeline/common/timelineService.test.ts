/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { MockContextKeyService } from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';

import { TimelineProvidersChangeEvent } from '../../../../../../src/vs/workbench/contrib/timeline/common/timeline.js';
import { TimelineService } from '../../../../../../src/vs/workbench/contrib/timeline/common/timelineService.js';

suite('TimelineService', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('removing one kind of provider with a shared id reloads the other kind', () => {
        const service = store.add(new TimelineService(new NullLogService(), store.add(new MockContextKeyService())));
        const events: TimelineProvidersChangeEvent[] = [];
        store.add(service.onDidChangeProviders((e) => events.push(e)));
        const registerFile = () =>
            service.registerTimelineProvider({
                id: 'shared',
                label: 'Shared',
                scheme: 'file',
                provideTimeline: () => Promise.resolve(undefined),
                dispose() {}
            });
        const registerWorkspace = () =>
            service.registerWorkspaceTimelineProvider({
                id: 'shared',
                label: 'Shared',
                provideWorkspaceTimeline: () => Promise.resolve(undefined),
                dispose() {}
            });

        const file = registerFile();
        const workspace = registerWorkspace();
        events.length = 0;
        workspace.dispose();
        file.dispose();
        const workspaceRemoved = events.splice(0);

        const file2 = registerFile();
        const workspace2 = registerWorkspace();
        events.length = 0;
        file2.dispose();
        workspace2.dispose();

        assert.deepStrictEqual(
            { workspaceRemoved, fileRemoved: events },
            {
                workspaceRemoved: [{ removed: ['shared'], added: ['shared'] }, { removed: ['shared'] }],
                fileRemoved: [{ removed: ['shared'], added: ['shared'] }, { removed: ['shared'] }]
            }
        );
    });
});

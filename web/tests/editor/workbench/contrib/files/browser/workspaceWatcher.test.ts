/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Emitter, Event } from '@/vs/base/common/event.js';
import { toDisposable } from '@/vs/base/common/lifecycle.js';
import { extUri } from '@/vs/base/common/resources.js';
import { URI } from '@/vs/base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/tests/editor/core/common/utils.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { IFileService } from '@/vs/platform/files/common/files.js';
import { INotificationService } from '@/vs/platform/notification/common/notification.js';
import { IOpenerService } from '@/vs/platform/opener/common/opener.js';
import { ITelemetryService } from '@/vs/platform/telemetry/common/telemetry.js';
import { NullTelemetryService } from '@/vs/platform/telemetry/common/telemetryUtils.js';
import { TestConfigurationService } from '@web/tests/editor/platform/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@web/tests/editor/platform/instantiation/common/instantiationServiceMock.js';
import { testWorkspace } from '@web/tests/editor/platform/workspace/common/testWorkspace.js';
import { IUriIdentityService } from '@/vs/platform/uriIdentity/common/uriIdentity.js';
import {
    IWorkspace,
    IWorkspaceContextService,
    IWorkspaceFoldersChangeEvent,
    WorkbenchState
} from '@/vs/platform/workspace/common/workspace.js';

import { WorkspaceWatcher } from '@/vs/workbench/contrib/files/browser/workspaceWatcher.js';
import { IHostService } from '@/vs/workbench/services/host/browser/host.js';

suite('WorkspaceWatcher', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('stops watching a folder that was added to a single-folder workspace and removed again', () => {
        const onDidChangeWorkspaceFolders = store.add(new Emitter<IWorkspaceFoldersChangeEvent>());
        const onDidChangeWorkbenchState = store.add(new Emitter<WorkbenchState>());
        let workspace: IWorkspace = testWorkspace(URI.file('/a'));

        const watched: string[] = [];
        const instantiationService = store.add(new TestInstantiationService());
        instantiationService.stub(IWorkspaceContextService, {
            onDidChangeWorkspaceFolders: onDidChangeWorkspaceFolders.event,
            onDidChangeWorkbenchState: onDidChangeWorkbenchState.event,
            getWorkspace: () => workspace
        });
        instantiationService.stub(IFileService, {
            onDidWatchError: Event.None,
            watch: (resource: URI) => {
                watched.push(resource.path);
                return toDisposable(() => watched.splice(watched.indexOf(resource.path), 1));
            }
        });
        instantiationService.stub(IConfigurationService, new TestConfigurationService());
        instantiationService.stub(IUriIdentityService, { extUri });
        instantiationService.stub(INotificationService, {});
        instantiationService.stub(IOpenerService, {});
        instantiationService.stub(IHostService, {});
        instantiationService.stub(ITelemetryService, NullTelemetryService);

        store.add(instantiationService.createInstance(WorkspaceWatcher));

        // Adding a folder to a single-folder window changes the workbench
        // state before the workspace folders change event is fired
        workspace = testWorkspace(URI.file('/a'), URI.file('/b'));
        const added = workspace.folders[1];
        onDidChangeWorkbenchState.fire(WorkbenchState.WORKSPACE);
        onDidChangeWorkspaceFolders.fire({ added: [added], removed: [], changed: [] });
        const watchedAfterAdd = [...watched];

        workspace = testWorkspace(URI.file('/a'));
        onDidChangeWorkspaceFolders.fire({ added: [], removed: [added], changed: [] });

        assert.deepStrictEqual(
            { watchedAfterAdd, watchedAfterRemove: watched },
            { watchedAfterAdd: ['/a', '/b'], watchedAfterRemove: ['/a'] }
        );
    });
});

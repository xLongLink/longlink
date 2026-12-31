/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Emitter, Event } from '@vswork/core/common/event.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { extUri } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { NullTelemetryService } from '@vswork/platform/telemetry/common/telemetryUtils.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { testWorkspace } from '@vswork/platform/tests/workspace/common/testWorkspace.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import {
    IWorkspace,
    IWorkspaceContextService,
    IWorkspaceFoldersChangeEvent,
    WorkbenchState
} from '@vswork/platform/workspace/common/workspace.js';

import { WorkspaceWatcher } from '../../../../../../src/vs/workbench/contrib/files/browser/workspaceWatcher.js';
import { IHostService } from '../../../../../../src/vs/workbench/services/host/browser/host.js';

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

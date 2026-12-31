/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Emitter } from '@vswork/core/common/event.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { TestCommandService } from '@vswork/editor/tests/browser/editorTestServices.js';
import { isIMenuItem, MenuId, MenuRegistry } from '@vswork/platform/actions/common/actions.js';
import { CommandsRegistry, ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import {
    INotificationHandle,
    INotificationService,
    NotificationMessage
} from '@vswork/platform/notification/common/notification.js';
import { MockContextKeyService } from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';
import { TestNotificationService } from '@vswork/platform/tests/notification/common/testNotificationService.js';
import { IURLService } from '@vswork/platform/url/common/url.js';
import {
    IWorkspaceContextService,
    IWorkspaceFoldersChangeEvent,
    toWorkspaceFolder,
    WorkbenchState,
    Workspace
} from '@vswork/platform/workspace/common/workspace.js';

import { WorkspaceSettingsAvailabilityContribution } from '../../../../../../src/vs/workbench/contrib/preferences/browser/workspaceSettingsAvailability.js';
import { CONTEXT_HAS_WORKSPACE_SETTINGS } from '../../../../../../src/vs/workbench/contrib/preferences/common/preferences.js';
import { IJSONEditingService } from '../../../../../../src/vs/workbench/services/configuration/common/jsonEditing.js';
import { PreferencesService } from '../../../../../../src/vs/workbench/services/preferences/browser/preferencesService.js';
import { IPreferencesService } from '../../../../../../src/vs/workbench/services/preferences/common/preferences.js';
import { IRemoteAgentService } from '../../../../../../src/vs/workbench/services/remote/common/remoteAgentService.js';
import { TestRemoteAgentService, workbenchInstantiationService } from '../../../browser/workbenchTestServices.js';
import { TestJSONEditingService } from '../../../services/configuration/common/testServices.js';

suite('WorkspaceSettingsAvailabilityContribution', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    test('registers the title button, and shows the commands opening workspace settings, only while the workspace has settings to open, as a window shows other workspaces', async () => {
        const onDidChangeWorkbenchState = disposables.add(new Emitter<WorkbenchState>());
        const onDidChangeWorkspaceFolders = disposables.add(new Emitter<IWorkspaceFoldersChangeEvent>());
        const onDidChangeWorkspaceName = disposables.add(new Emitter<void>());
        const createWorkspace = (configuration: URI | null, folders: URI[] = []) =>
            new Workspace(
                'workspace',
                folders.map((folder) => toWorkspaceFolder(folder)),
                false,
                configuration,
                () => false
            );
        // A workspace with neither a workspace file nor folders
        let workspace = createWorkspace(null);
        const contextKeyService = new MockContextKeyService();
        const messages: string[] = [];
        class RecordingNotificationService extends TestNotificationService {
            override info(message: NotificationMessage): INotificationHandle {
                messages.push(String(message));
                return super.info(message);
            }
        }

        const testInstantiationService = workbenchInstantiationService(undefined, disposables);
        testInstantiationService.stub(IWorkspaceContextService, {
            getWorkbenchState: () => WorkbenchState.WORKSPACE,
            getWorkspace: () => workspace,
            onDidChangeWorkbenchState: onDidChangeWorkbenchState.event,
            onDidChangeWorkspaceFolders: onDidChangeWorkspaceFolders.event,
            onDidChangeWorkspaceName: onDidChangeWorkspaceName.event
        });
        testInstantiationService.stub(IContextKeyService, contextKeyService);
        testInstantiationService.stub(INotificationService, new RecordingNotificationService());
        testInstantiationService.stub(IJSONEditingService, TestJSONEditingService);
        testInstantiationService.stub(IRemoteAgentService, TestRemoteAgentService);
        testInstantiationService.stub(ICommandService, TestCommandService);
        testInstantiationService.stub(IURLService, { registerHandler: () => ({ dispose: () => {} }) });
        const collection = new ServiceCollection();
        collection.set(IPreferencesService, new SyncDescriptor(PreferencesService));
        const instantiationService = disposables.add(testInstantiationService.createChild(collection));
        const preferencesService = disposables.add(instantiationService.createInstance(PreferencesService));
        instantiationService.stub(IPreferencesService, preferencesService);

        const registered = () => {
            const titleButtons = MenuRegistry.getMenuItems(MenuId.EditorTitle).filter(
                (item) => isIMenuItem(item) && item.command.id === WorkspaceSettingsAvailabilityContribution.COMMAND_ID
            );
            return {
                command: !!CommandsRegistry.getCommand(WorkspaceSettingsAvailabilityContribution.COMMAND_ID),
                titleButtons: titleButtons.map(
                    (item) => /\/workspace\/\w+\.code-workspace/.exec(item.when?.serialize() ?? '')?.[0]
                ),
                hasWorkspaceSettings: contextKeyService.getContextKeyValue(CONTEXT_HAS_WORKSPACE_SETTINGS.key)
            };
        };
        const states: ReturnType<typeof registered>[] = [];

        const contribution = instantiationService.createInstance(WorkspaceSettingsAvailabilityContribution);
        states.push(registered());
        onDidChangeWorkbenchState.fire(WorkbenchState.WORKSPACE);
        states.push(registered());

        // The commands opening workspace settings are hidden from the Command Palette without workspace settings; run another way, such as
        // from a keybinding, the user is told there are no workspace settings to open, rather than it failing or doing nothing
        const openInMode = await preferencesService.openWorkspaceSettings({ jsonEditor: false }).then(
            () => 'opened',
            (error: unknown) => ({ rejectedWith: error })
        );

        // Showing a workspace file brings its settings
        workspace = createWorkspace(URI.file('/workspace/test.code-workspace'));
        onDidChangeWorkspaceName.fire();
        states.push(registered());

        // Save Workspace As moves the settings to another file, in the same workbench state
        workspace = createWorkspace(URI.file('/workspace/other.code-workspace'));
        onDidChangeWorkspaceName.fire();
        states.push(registered());

        // Showing no workspace file takes them away
        workspace = createWorkspace(null);
        onDidChangeWorkspaceName.fire();
        states.push(registered());

        // A folder added brings settings to open, but not the title button of the workspace file
        workspace = createWorkspace(null, [URI.file('/repo')]);
        onDidChangeWorkspaceFolders.fire({ added: [], removed: [], changed: [] });
        states.push(registered());
        // Nor when the title button is updated then, as the folder's settings file has a button of its own
        onDidChangeWorkspaceName.fire();
        states.push(registered());

        workspace = createWorkspace(URI.file('/workspace/test.code-workspace'));
        onDidChangeWorkspaceName.fire();
        contribution.dispose();
        states.push(registered());

        assert.deepStrictEqual(
            { states, openInMode, messages },
            {
                states: [
                    { command: false, titleButtons: [], hasWorkspaceSettings: false },
                    { command: false, titleButtons: [], hasWorkspaceSettings: false },
                    { command: true, titleButtons: ['/workspace/test.code-workspace'], hasWorkspaceSettings: true },
                    { command: true, titleButtons: ['/workspace/other.code-workspace'], hasWorkspaceSettings: true },
                    { command: false, titleButtons: [], hasWorkspaceSettings: false },
                    { command: false, titleButtons: [], hasWorkspaceSettings: true },
                    { command: false, titleButtons: [], hasWorkspaceSettings: true },
                    { command: false, titleButtons: [], hasWorkspaceSettings: false }
                ],
                openInMode: { rejectedWith: null },
                messages: ['Open a folder or workspace first to create workspace or folder settings.']
            }
        );
    });
});

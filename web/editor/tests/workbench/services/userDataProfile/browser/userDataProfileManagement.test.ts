/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { Event } from '@vswork/core/common/event.js';
import { extUri } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import {
    IUserDataProfile,
    IUserDataProfilesService,
    toUserDataProfile
} from '@vswork/platform/userDataProfile/common/userDataProfile.js';
import {
    IAnyWorkspaceIdentifier,
    IWorkspaceContextService,
    Workspace
} from '@vswork/platform/workspace/common/workspace.js';

import { IWorkbenchEnvironmentService } from '../../../../../../src/vs/workbench/services/environment/common/environmentService.js';
import { IExtensionService } from '../../../../../../src/vs/workbench/services/extensions/common/extensions.js';
import { UserDataProfileManagementService } from '../../../../../../src/vs/workbench/services/userDataProfile/browser/userDataProfileManagement.js';
import { IUserDataProfileService } from '../../../../../../src/vs/workbench/services/userDataProfile/common/userDataProfile.js';

suite('UserDataProfileManagementService', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    const projectWorkspaceFile = URI.file('/user/project.code-workspace');

    async function switchProfile(
        otherProfileWorkspaces?: URI[]
    ): Promise<{ associated: IAnyWorkspaceIdentifier[]; current: string }> {
        const instantiationService = disposables.add(new TestInstantiationService());
        const defaultProfile = toUserDataProfile(
            'default',
            'Default',
            URI.file('/profiles/default'),
            URI.file('/cache')
        );
        const otherProfile: IUserDataProfile = {
            ...toUserDataProfile('other', 'Other', URI.file('/profiles/other'), URI.file('/cache')),
            workspaces: otherProfileWorkspaces
        };
        const associated: IAnyWorkspaceIdentifier[] = [];
        let current: IUserDataProfile = defaultProfile;

        instantiationService.stub(IUserDataProfilesService, {
            profiles: [defaultProfile, otherProfile],
            onDidChangeProfiles: Event.None,
            setProfileForWorkspace: (workspace: IAnyWorkspaceIdentifier) =>
                asPromise(() => {
                    associated.push(workspace);
                })
        });
        instantiationService.stub(IUserDataProfileService, {
            get currentProfile() {
                return current;
            },
            onDidChangeCurrentProfile: Event.None,
            updateCurrentProfile: (profile: IUserDataProfile) =>
                asPromise(() => {
                    current = profile;
                })
        });
        const workspace = new Workspace('window-id', [], false, projectWorkspaceFile, () => false);
        instantiationService.stub(IWorkspaceContextService, { getWorkspace: () => workspace });
        instantiationService.stub(IWorkbenchEnvironmentService, { remoteAuthority: undefined });
        instantiationService.stub(IUriIdentityService, { extUri });
        instantiationService.stub(IExtensionService, {
            stopExtensionHosts: () => Promise.resolve(true),
            startExtensionHosts: async () => {}
        });

        const service = disposables.add(instantiationService.createInstance(UserDataProfileManagementService));
        await service.switchProfile(otherProfile);
        return { associated, current: current.id };
    }

    test('associates a workspace window with its workspace file', async () => {
        assert.deepStrictEqual(await switchProfile(), {
            associated: [{ id: 'window-id', configPath: projectWorkspaceFile }],
            current: 'default'
        });
    });
});

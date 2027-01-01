/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { InMemoryUserDataProfilesService, IUserDataProfile } from '@/vs/platform/userDataProfile/common/userDataProfile.js';

export class BrowserUserDataProfilesService extends InMemoryUserDataProfilesService {
    override getProfileForWorkspace(): IUserDataProfile {
        return this.defaultProfile;
    }

    override async createProfile(): Promise<never> {
        throw new Error('Only the default user profile is supported.');
    }

    override async cleanUp(): Promise<void> {
        // Previously saved profiles are outside the active list and must not be deleted as orphans.
    }
}

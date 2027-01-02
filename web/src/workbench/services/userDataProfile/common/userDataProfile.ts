/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@/base/common/codicons.js';
import { Event } from '@/base/common/event.js';
import { localize } from '@/nls.js';
import { RawContextKey } from '@/platform/contextkey/common/contextkey.js';
import { createDecorator } from '@/platform/instantiation/common/instantiation.js';
import { registerIcon } from '@/platform/theme/common/iconRegistry.js';
import {
    IUserDataProfile,
    IUserDataProfileOptions,
    IUserDataProfileUpdateOptions
} from '@/platform/userDataProfile/common/userDataProfile.js';

export interface DidChangeUserDataProfileEvent {
    readonly previous: IUserDataProfile;
    readonly profile: IUserDataProfile;
    join(promise: Promise<void>): void;
    /** Resolves once all {@link join} promises registered for this profile change have settled. */
    readonly settled?: Promise<void>;
}

export const IUserDataProfileService = createDecorator<IUserDataProfileService>('IUserDataProfileService');
export interface IUserDataProfileService {
    readonly _serviceBrand: undefined;
    readonly currentProfile: IUserDataProfile;
    readonly onDidChangeCurrentProfile: Event<DidChangeUserDataProfileEvent>;
    /** Resolves once an in-flight {@link updateCurrentProfile} transition finishes its joined reloads, or `undefined` when idle. */
    readonly currentProfileSettled?: Promise<void>;
    updateCurrentProfile(currentProfile: IUserDataProfile): Promise<void>;
}

export interface IProfileTemplateInfo {
    readonly name: string;
    readonly url: string;
}

export const IUserDataProfileManagementService = createDecorator<IUserDataProfileManagementService>(
    'IUserDataProfileManagementService'
);
export interface IUserDataProfileManagementService {
    readonly _serviceBrand: undefined;

    createProfile(name: string, options?: IUserDataProfileOptions): Promise<IUserDataProfile>;
    createAndEnterProfile(name: string, options?: IUserDataProfileOptions): Promise<IUserDataProfile>;
    createAndEnterTransientProfile(): Promise<IUserDataProfile>;
    removeProfile(profile: IUserDataProfile): Promise<void>;
    updateProfile(profile: IUserDataProfile, updateOptions: IUserDataProfileUpdateOptions): Promise<IUserDataProfile>;
    switchProfile(profile: IUserDataProfile): Promise<void>;
    getBuiltinProfileTemplates(): Promise<IProfileTemplateInfo[]>;
    getDefaultProfileToUse(): IUserDataProfile;
}

export const defaultUserDataProfileIcon = registerIcon(
    'defaultProfile-icon',
    Codicon.settings,
    localize('defaultProfileIcon', 'Icon for Default Profile.')
);

export const CURRENT_PROFILE_CONTEXT = new RawContextKey<string>('currentProfile', '');

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '@vswork/core/common/uri.js';
import { IChannel } from '@vswork/core/parts/ipc/common/ipc.js';
import { IAllowedExtensionsService } from '@vswork/platform/extensionManagement/common/extensionManagement.js';
import { ExtensionIdentifier } from '@vswork/platform/extensions/common/extensions.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { IUserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfile.js';

import { IRemoteUserDataProfilesService } from '@/vs/workbench/services/userDataProfile/common/remoteUserDataProfiles.js';
import { IUserDataProfileService } from '@/vs/workbench/services/userDataProfile/common/userDataProfile.js';
import { DidChangeProfileEvent, IProfileAwareExtensionManagementService } from '@/vs/workbench/services/extensionManagement/common/extensionManagement.js';
import { ProfileAwareExtensionManagementChannelClient } from '@/vs/workbench/services/extensionManagement/common/extensionManagementChannelClient.js';

export class RemoteExtensionManagementService
    extends ProfileAwareExtensionManagementChannelClient
    implements IProfileAwareExtensionManagementService
{
    constructor(
        channel: IChannel,
        @IProductService productService: IProductService,
        @IAllowedExtensionsService
        allowedExtensionsService: IAllowedExtensionsService,
        @IUserDataProfileService userDataProfileService: IUserDataProfileService,
        @IUserDataProfilesService
        private readonly userDataProfilesService: IUserDataProfilesService,
        @IRemoteUserDataProfilesService
        private readonly remoteUserDataProfilesService: IRemoteUserDataProfilesService,
        @IUriIdentityService uriIdentityService: IUriIdentityService
    ) {
        super(channel, productService, allowedExtensionsService, userDataProfileService, uriIdentityService);
    }

    protected async filterEvent(profileLocation: URI, applicationScoped: boolean): Promise<boolean> {
        if (applicationScoped) {
            return true;
        }
        if (!profileLocation && this.userDataProfileService.currentProfile.isDefault) {
            return true;
        }
        const currentRemoteProfile = await this.remoteUserDataProfilesService.getRemoteProfile(
            this.userDataProfileService.currentProfile
        );
        if (this.uriIdentityService.extUri.isEqual(currentRemoteProfile.extensionsResource, profileLocation)) {
            return true;
        }
        return false;
    }

    protected override getProfileLocation(profileLocation: URI): Promise<URI>;
    protected override getProfileLocation(profileLocation?: URI): Promise<URI | undefined>;
    protected override async getProfileLocation(profileLocation?: URI): Promise<URI | undefined> {
        if (!profileLocation && this.userDataProfileService.currentProfile.isDefault) {
            return undefined;
        }
        profileLocation = await super.getProfileLocation(profileLocation);
        let profile = this.userDataProfilesService.profiles.find((p) =>
            this.uriIdentityService.extUri.isEqual(p.extensionsResource, profileLocation)
        );
        if (profile) {
            profile = await this.remoteUserDataProfilesService.getRemoteProfile(profile);
        } else {
            profile = (await this.remoteUserDataProfilesService.getRemoteProfiles()).find((p) =>
                this.uriIdentityService.extUri.isEqual(p.extensionsResource, profileLocation)
            );
        }
        return profile?.extensionsResource;
    }

    protected override async switchExtensionsProfile(
        previousProfileLocation: URI,
        currentProfileLocation: URI,
        preserveExtensions?: ExtensionIdentifier[]
    ): Promise<DidChangeProfileEvent> {
        const remoteProfiles = await this.remoteUserDataProfilesService.getRemoteProfiles();
        const previousProfile = remoteProfiles.find((p) =>
            this.uriIdentityService.extUri.isEqual(p.extensionsResource, previousProfileLocation)
        );
        const currentProfile = remoteProfiles.find((p) =>
            this.uriIdentityService.extUri.isEqual(p.extensionsResource, currentProfileLocation)
        );
        if (previousProfile?.id === currentProfile?.id) {
            return { added: [], removed: [] };
        }
        return super.switchExtensionsProfile(previousProfileLocation, currentProfileLocation, preserveExtensions);
    }
}

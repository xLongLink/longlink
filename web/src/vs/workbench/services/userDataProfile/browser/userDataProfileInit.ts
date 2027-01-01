/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise, Barrier, Promises } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { isString } from '@vswork/core/common/types.js';
import { URI } from '@vswork/core/common/uri.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { asJson, IRequestService } from '@vswork/platform/request/common/request.js';
import { IStorageService, StorageScope } from '@vswork/platform/storage/common/storage.js';
import { ProfileResourceType } from '@vswork/platform/userDataProfile/common/userDataProfile.js';

import { IBrowserWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/browser/environmentService.js';
import { IUserDataInitializer } from '@/vs/workbench/services/userData/browser/userDataInit.js';
import {
    IProfileResourceInitializer,
    IUserDataProfileService,
    IUserDataProfileTemplate
} from '@/vs/workbench/services/userDataProfile/common/userDataProfile.js';
import { GlobalStateResourceInitializer } from '@/vs/workbench/services/userDataProfile/browser/globalStateResource.js';
import { KeybindingsResourceInitializer } from '@/vs/workbench/services/userDataProfile/browser/keybindingsResource.js';
import { McpResourceInitializer } from '@/vs/workbench/services/userDataProfile/browser/mcpProfileResource.js';
import { SettingsResourceInitializer } from '@/vs/workbench/services/userDataProfile/browser/settingsResource.js';
import { TasksResourceInitializer } from '@/vs/workbench/services/userDataProfile/browser/tasksResource.js';

export class UserDataProfileInitializer implements IUserDataInitializer {
    _serviceBrand: undefined;

    private readonly initialized: ProfileResourceType[] = [];
    private readonly initializationFinished = new Barrier();

    constructor(
        @IBrowserWorkbenchEnvironmentService
        private readonly environmentService: IBrowserWorkbenchEnvironmentService,
        @IFileService private readonly fileService: IFileService,
        @IUserDataProfileService
        private readonly userDataProfileService: IUserDataProfileService,
        @IStorageService private readonly storageService: IStorageService,
        @ILogService private readonly logService: ILogService,
        @IRequestService private readonly requestService: IRequestService
    ) {}

    async whenInitializationFinished(): Promise<void> {
        await this.initializationFinished.wait();
    }

    requiresInitialization(): Promise<boolean> {
        return asPromise(() => {
            if (!this.environmentService.options?.profile?.contents) {
                return false;
            }
            if (!this.storageService.isNew(StorageScope.PROFILE)) {
                return false;
            }
            return true;
        });
    }

    async initializeRequiredResources(): Promise<void> {
        this.logService.trace(`UserDataProfileInitializer#initializeRequiredResources`);
        const promises = [];
        const profileTemplate = await this.getProfileTemplate();
        if (profileTemplate?.settings) {
            promises.push(
                this.initialize(
                    new SettingsResourceInitializer(this.userDataProfileService, this.fileService, this.logService),
                    profileTemplate.settings,
                    ProfileResourceType.Settings
                )
            );
        }
        if (profileTemplate?.globalState) {
            promises.push(
                this.initialize(
                    new GlobalStateResourceInitializer(this.storageService),
                    profileTemplate.globalState,
                    ProfileResourceType.GlobalState
                )
            );
        }
        await Promise.all(promises);
    }

    async initializeOtherResources(): Promise<void> {
        try {
            this.logService.trace(`UserDataProfileInitializer#initializeOtherResources`);
            const promises = [];
            const profileTemplate = await this.getProfileTemplate();
            if (profileTemplate?.keybindings) {
                promises.push(
                    this.initialize(
                        new KeybindingsResourceInitializer(
                            this.userDataProfileService,
                            this.fileService,
                            this.logService
                        ),
                        profileTemplate.keybindings,
                        ProfileResourceType.Keybindings
                    )
                );
            }
            if (profileTemplate?.tasks) {
                promises.push(
                    this.initialize(
                        new TasksResourceInitializer(this.userDataProfileService, this.fileService, this.logService),
                        profileTemplate.tasks,
                        ProfileResourceType.Tasks
                    )
                );
            }
            if (profileTemplate?.mcp) {
                promises.push(
                    this.initialize(
                        new McpResourceInitializer(this.userDataProfileService, this.fileService, this.logService),
                        profileTemplate.mcp,
                        ProfileResourceType.Mcp
                    )
                );
            }
            await Promises.settled(promises);
        } finally {
            this.initializationFinished.open();
        }
    }

    private profileTemplatePromise: Promise<IUserDataProfileTemplate | null> | undefined;
    private getProfileTemplate(): Promise<IUserDataProfileTemplate | null> {
        if (!this.profileTemplatePromise) {
            this.profileTemplatePromise = this.doGetProfileTemplate();
        }
        return this.profileTemplatePromise;
    }

    private async doGetProfileTemplate(): Promise<IUserDataProfileTemplate | null> {
        if (!this.environmentService.options?.profile?.contents) {
            return null;
        }
        if (isString(this.environmentService.options.profile.contents)) {
            try {
                return JSON.parse(this.environmentService.options.profile.contents) as IUserDataProfileTemplate;
            } catch (error) {
                this.logService.error(error as Error);
                return null;
            }
        }
        try {
            const url = URI.revive(this.environmentService.options.profile.contents).toString(true);
            const context = await this.requestService.request(
                { type: 'GET', url, callSite: 'userDataProfileInit.initializeProfile' },
                CancellationToken.None
            );
            if (context.res.statusCode === 200) {
                return await asJson(context);
            } else {
                this.logService.warn(
                    `UserDataProfileInitializer: Failed to get profile from URL: ${url}. Status code: ${context.res.statusCode}.`
                );
            }
        } catch (error) {
            this.logService.error(error as Error);
        }
        return null;
    }

    private async initialize(
        initializer: IProfileResourceInitializer,
        content: string,
        profileResource: ProfileResourceType
    ): Promise<void> {
        try {
            if (this.initialized.includes(profileResource)) {
                this.logService.info(`UserDataProfileInitializer: ${profileResource} initialized already.`);
                return;
            }
            this.initialized.push(profileResource);
            this.logService.trace(`UserDataProfileInitializer: Initializing ${profileResource}`);
            await initializer.initialize(content);
            this.logService.info(`UserDataProfileInitializer: Initialized ${profileResource}`);
        } catch (error) {
            this.logService.info(`UserDataProfileInitializer: Error while initializing ${profileResource}`);
            this.logService.error(error as Error);
        }
    }
}

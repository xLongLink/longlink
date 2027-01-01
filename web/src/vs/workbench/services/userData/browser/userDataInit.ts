/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { mark } from '@vswork/core/common/performance.js';
import { isWeb } from '@vswork/core/common/platform.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';

import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@/vs/workbench/common/contributions.js';

export interface IUserDataInitializer {
    requiresInitialization(): Promise<boolean>;
    whenInitializationFinished(): Promise<void>;
    initializeRequiredResources(): Promise<void>;
    initializeOtherResources(): Promise<void>;
}

export const IUserDataInitializationService = createDecorator<IUserDataInitializationService>(
    'IUserDataInitializationService'
);
export interface IUserDataInitializationService extends IUserDataInitializer {
    _serviceBrand: undefined;
}

export class UserDataInitializationService implements IUserDataInitializationService {
    _serviceBrand: undefined;

    constructor(private readonly initializers: IUserDataInitializer[] = []) {}

    async whenInitializationFinished(): Promise<void> {
        if (await this.requiresInitialization()) {
            await Promise.all(this.initializers.map((initializer) => initializer.whenInitializationFinished()));
        }
    }

    async requiresInitialization(): Promise<boolean> {
        return (await Promise.all(this.initializers.map((initializer) => initializer.requiresInitialization()))).some(
            (result) => result
        );
    }

    async initializeRequiredResources(): Promise<void> {
        if (await this.requiresInitialization()) {
            await Promise.all(this.initializers.map((initializer) => initializer.initializeRequiredResources()));
        }
    }

    async initializeOtherResources(): Promise<void> {
        if (await this.requiresInitialization()) {
            await Promise.all(this.initializers.map((initializer) => initializer.initializeOtherResources()));
        }
    }
}

class InitializeOtherResourcesContribution implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.initializeOtherResources';

    constructor(
        @IUserDataInitializationService
        userDataInitializeService: IUserDataInitializationService
    ) {
        this.initializeOtherResource(userDataInitializeService).catch(onUnexpectedError);
    }

    private async initializeOtherResource(userDataInitializeService: IUserDataInitializationService): Promise<void> {
        if (await userDataInitializeService.requiresInitialization()) {
            mark('code/willInitOtherUserData');
            await userDataInitializeService.initializeOtherResources();
            mark('code/didInitOtherUserData');
        }
    }
}

if (isWeb) {
    registerWorkbenchContribution2(
        InitializeOtherResourcesContribution.ID,
        InitializeOtherResourcesContribution,
        WorkbenchPhase.AfterRestored
    );
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';

import { IUserActivityService } from '@/vs/workbench/services/userActivity/common/userActivityService.js';

class UserActivityRegistry {
    private todo: { new (s: IUserActivityService, ...args: unknown[]): unknown }[] = [];

    public add = (ctor: { new (s: IUserActivityService, ...args: unknown[]): unknown }) => {
        this.todo.push(ctor);
    };

    public take(userActivityService: IUserActivityService, instantiation: IInstantiationService) {
        this.add = (ctor) => instantiation.createInstance(ctor, userActivityService);
        this.todo.forEach(this.add);
        this.todo = [];
    }
}

export const userActivityRegistry = new UserActivityRegistry();

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';

import { IPowerService, PowerSaveBlockerType, SystemIdleState, ThermalState } from '@/vs/workbench/services/power/common/powerService.js';

/**
 * Browser stub implementation of IPowerService.
 * Power APIs are not available in web environments.
 */
export class BrowserPowerService extends Disposable implements IPowerService {
    declare readonly _serviceBrand: undefined;

    // Events never fire in browser
    readonly onDidSuspend = Event.None;
    readonly onDidResume = Event.None;
    readonly onDidChangeOnBatteryPower = Event.None;
    readonly onDidChangeThermalState = Event.None;
    readonly onDidChangeSpeedLimit = Event.None;
    readonly onWillShutdown = Event.None;
    readonly onDidLockScreen = Event.None;
    readonly onDidUnlockScreen = Event.None;

    getSystemIdleState(_idleThreshold: number): Promise<SystemIdleState> {
        return Promise.resolve('unknown');
    }

    getSystemIdleTime(): Promise<number> {
        return Promise.resolve(0);
    }

    getCurrentThermalState(): Promise<ThermalState> {
        return Promise.resolve('unknown');
    }

    isOnBatteryPower(): Promise<boolean> {
        return Promise.resolve(false);
    }

    startPowerSaveBlocker(_type: PowerSaveBlockerType): Promise<number> {
        // Return a fake ID (no-op in browser)
        return Promise.resolve(-1);
    }

    stopPowerSaveBlocker(_id: number): Promise<boolean> {
        return Promise.resolve(false);
    }

    isPowerSaveBlockerStarted(_id: number): Promise<boolean> {
        return Promise.resolve(false);
    }
}

registerSingleton(IPowerService, BrowserPowerService, InstantiationType.Delayed);

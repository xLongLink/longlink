/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { joinPath } from '@vswork/core/common/resources.js';
import { localize } from '@vswork/core/nls.js';

import { IEnvironmentService } from '@/vs/platform/environment/common/environment.js';
import { AbstractLogger, ILogger, ILoggerService } from '@/vs/platform/log/common/log.js';
import { IUserDataSyncLogService, USER_DATA_SYNC_LOG_ID } from '@/vs/platform/userDataSync/common/userDataSync.js';

export class UserDataSyncLogService extends AbstractLogger implements IUserDataSyncLogService {
    declare readonly _serviceBrand: undefined;
    private readonly logger: ILogger;

    constructor(
        @ILoggerService loggerService: ILoggerService,
        @IEnvironmentService environmentService: IEnvironmentService
    ) {
        super();
        this.logger = this._register(
            loggerService.createLogger(joinPath(environmentService.logsHome, `${USER_DATA_SYNC_LOG_ID}.log`), {
                id: USER_DATA_SYNC_LOG_ID,
                name: localize('userDataSyncLog', 'Settings Sync')
            })
        );
    }

    trace(message: string, ...args: unknown[]): void {
        this.logger.trace(message, ...args);
    }

    debug(message: string, ...args: unknown[]): void {
        this.logger.debug(message, ...args);
    }

    info(message: string, ...args: unknown[]): void {
        this.logger.info(message, ...args);
    }

    warn(message: string, ...args: unknown[]): void {
        this.logger.warn(message, ...args);
    }

    error(message: string | Error, ...args: unknown[]): void {
        this.logger.error(message, ...args);
    }

    flush(): void {
        Promise.resolve(this.logger.flush()).catch(onUnexpectedError);
    }
}

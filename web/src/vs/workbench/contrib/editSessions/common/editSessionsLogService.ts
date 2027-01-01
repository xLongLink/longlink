/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { joinPath } from '@vswork/core/common/resources.js';
import { localize } from '@vswork/core/nls.js';
import { IEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { AbstractLogger, ILogger, ILoggerService } from '@vswork/platform/log/common/log.js';

import { windowLogGroup } from '@/vs/workbench/services/log/common/logConstants.js';
import { editSessionsLogId, IEditSessionsLogService } from '@/vs/workbench/contrib/editSessions/common/editSessions.js';

export class EditSessionsLogService extends AbstractLogger implements IEditSessionsLogService {
    declare readonly _serviceBrand: undefined;
    private readonly logger: ILogger;

    constructor(
        @ILoggerService loggerService: ILoggerService,
        @IEnvironmentService environmentService: IEnvironmentService
    ) {
        super();
        this.logger = this._register(
            loggerService.createLogger(joinPath(environmentService.logsHome, `${editSessionsLogId}.log`), {
                id: editSessionsLogId,
                name: localize('cloudChangesLog', 'Cloud Changes'),
                group: windowLogGroup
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

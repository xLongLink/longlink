/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@vswork/core/common/lifecycle.js';
import * as nls from '@vswork/core/nls.js';
import { ILogger, ILoggerService } from '@vswork/platform/log/common/log.js';

import { windowLogGroup } from '@/vs/workbench/services/log/common/logConstants.js';
import { INotebookLoggingService } from '@/vs/workbench/contrib/notebook/common/notebookLoggingService.js';

const logChannelId = 'notebook.rendering';

export class NotebookLoggingService extends Disposable implements INotebookLoggingService {
    _serviceBrand: undefined;

    static ID: string = 'notebook';
    private readonly _logger: ILogger;

    constructor(@ILoggerService loggerService: ILoggerService) {
        super();
        this._logger = this._register(
            loggerService.createLogger(logChannelId, {
                name: nls.localize('renderChannelName', 'Notebook'),
                group: windowLogGroup
            })
        );
    }

    trace(category: string, output: string): void {
        this._logger.trace(`[${category}] ${output}`);
    }

    debug(category: string, output: string): void {
        this._logger.debug(`[${category}] ${output}`);
    }

    info(category: string, output: string): void {
        this._logger.info(`[${category}] ${output}`);
    }

    warn(category: string, output: string): void {
        this._logger.warn(`[${category}] ${output}`);
    }

    error(category: string, output: string): void {
        this._logger.error(`[${category}] ${output}`);
    }
}

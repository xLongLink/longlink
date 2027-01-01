/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { revive } from '@vswork/core/common/marshalling.js';
import { URI, UriComponents } from '@vswork/core/common/uri.js';
import {
    AbstractLoggerService,
    AbstractMessageLogger,
    ILogger,
    ILoggerOptions,
    LogLevel
} from '@vswork/platform/log/common/log.js';

import { ExtHostLogLevelServiceShape, MainContext, MainThreadLoggerShape } from '@/vs/workbench/api/common/extHost.protocol.js';
import { IExtHostInitDataService } from '@/vs/workbench/api/common/extHostInitDataService.js';
import { IExtHostRpcService } from '@/vs/workbench/api/common/extHostRpcService.js';

export class ExtHostLoggerService extends AbstractLoggerService implements ExtHostLogLevelServiceShape {
    declare readonly _serviceBrand: undefined;
    protected readonly _proxy: MainThreadLoggerShape;

    constructor(
        @IExtHostRpcService rpc: IExtHostRpcService,
        @IExtHostInitDataService initData: IExtHostInitDataService
    ) {
        super(
            initData.logLevel,
            initData.logsLocation,
            initData.loggers.map((logger) => revive(logger))
        );
        this._proxy = rpc.getProxy(MainContext.MainThreadLogger);
    }

    $setLogLevel(logLevel: LogLevel, resource?: UriComponents): void {
        if (resource) {
            this.setLogLevel(URI.revive(resource), logLevel);
        } else {
            this.setLogLevel(logLevel);
        }
    }

    override setVisibility(resource: URI, visibility: boolean): void {
        super.setVisibility(resource, visibility);
        this._proxy.$setVisibility(resource, visibility)?.catch(onUnexpectedError);
    }

    protected doCreateLogger(resource: URI, logLevel: LogLevel, options?: ILoggerOptions): ILogger {
        return new Logger(this._proxy, resource, logLevel, options);
    }
}

class Logger extends AbstractMessageLogger {
    private isLoggerCreated: boolean = false;
    private buffer: [LogLevel, string][] = [];

    constructor(
        private readonly proxy: MainThreadLoggerShape,
        private readonly file: URI,
        logLevel: LogLevel,
        loggerOptions?: ILoggerOptions
    ) {
        super(loggerOptions?.logLevel === 'always');
        this.setLevel(logLevel);
        this.proxy
            .$createLogger(file, loggerOptions)
            .then(() => {
                this.doLog(this.buffer);
                this.isLoggerCreated = true;
            })
            .catch(onUnexpectedError);
    }

    protected log(level: LogLevel, message: string) {
        const messages: [LogLevel, string][] = [[level, message]];
        if (this.isLoggerCreated) {
            this.doLog(messages);
        } else {
            this.buffer.push(...messages);
        }
    }

    private doLog(messages: [LogLevel, string][]) {
        this.proxy.$log(this.file, messages);
    }

    override flush(): void {
        this.proxy.$flush(this.file);
    }
}

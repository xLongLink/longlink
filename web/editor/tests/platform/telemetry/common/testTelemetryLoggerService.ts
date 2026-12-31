/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@vswork/core/common/event.js';
import { URI } from '@vswork/core/common/uri.js';

import { AbstractLogger, DEFAULT_LOG_LEVEL, ILogger, ILoggerService, LogLevel } from '../../../../../src/vs/platform/log/common/log.js';

class TestTelemetryLogger extends AbstractLogger implements ILogger {
    public logs: string[] = [];

    constructor(logLevel: LogLevel = DEFAULT_LOG_LEVEL) {
        super();
        this.setLevel(logLevel);
    }

    trace(message: string, ...args: unknown[]): void {
        if (this.canLog(LogLevel.Trace)) {
            this.logs.push(message + JSON.stringify(args));
        }
    }

    debug(message: string, ..._args: unknown[]): void {
        if (this.canLog(LogLevel.Debug)) {
            this.logs.push(message);
        }
    }

    info(message: string, ..._args: unknown[]): void {
        if (this.canLog(LogLevel.Info)) {
            this.logs.push(message);
        }
    }

    warn(message: string | Error, ..._args: unknown[]): void {
        if (this.canLog(LogLevel.Warning)) {
            this.logs.push(message.toString());
        }
    }

    error(message: string, ..._args: unknown[]): void {
        if (this.canLog(LogLevel.Error)) {
            this.logs.push(message);
        }
    }
    flush(): void {}
}

export class TestTelemetryLoggerService implements ILoggerService {
    _serviceBrand: undefined;

    logger?: TestTelemetryLogger;
    loggerId?: string | URI;

    constructor(private readonly logLevel: LogLevel) {}

    getLogger(id?: string | URI) {
        if (id) {
            this.loggerId = id;
        }
        return this.logger;
    }

    createLogger(id?: string | URI) {
        if (id) {
            this.loggerId = id;
        }
        if (!this.logger) {
            this.logger = new TestTelemetryLogger(this.logLevel);
        }

        return this.logger;
    }

    onDidChangeVisibility = Event.None;
    onDidChangeLogLevel = Event.None;
    onDidChangeLoggers = Event.None;
    setLogLevel(): void {}
    getLogLevel() {
        return LogLevel.Info;
    }
    setVisibility(): void {}
    getDefaultLogLevel() {
        return this.logLevel;
    }
    registerLogger() {}
    deregisterLogger(): void {}
    getRegisteredLoggers() {
        return [];
    }
    getRegisteredLogger() {
        return undefined;
    }
}

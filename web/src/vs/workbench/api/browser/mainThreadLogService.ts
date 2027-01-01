/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { URI, UriComponents, UriDto } from '@vswork/core/common/uri.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { IEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import {
    ILoggerOptions,
    ILoggerResource,
    ILoggerService,
    ILogService,
    isLogLevel,
    log,
    LogLevel,
    LogLevelToString,
    parseLogLevel
} from '@vswork/platform/log/common/log.js';

import { extHostNamedCustomer, IExtHostContext } from '@/vs/workbench/services/extensions/common/extHostCustomers.js';
import { ExtHostContext, MainContext, MainThreadLoggerShape } from '@/vs/workbench/api/common/extHost.protocol.js';

@extHostNamedCustomer(MainContext.MainThreadLogger)
export class MainThreadLoggerService implements MainThreadLoggerShape {
    private readonly disposables = new DisposableStore();

    constructor(
        extHostContext: IExtHostContext,
        @ILoggerService private readonly loggerService: ILoggerService
    ) {
        const proxy = extHostContext.getProxy(ExtHostContext.ExtHostLogLevelServiceShape);
        this.disposables.add(
            loggerService.onDidChangeLogLevel((arg) => {
                if (isLogLevel(arg)) {
                    proxy.$setLogLevel(arg)?.catch(onUnexpectedError);
                } else {
                    proxy.$setLogLevel(arg[1], arg[0])?.catch(onUnexpectedError);
                }
            })
        );
    }

    $log(file: UriComponents, messages: [LogLevel, string][]): void {
        const logger = this.loggerService.getLogger(URI.revive(file));
        if (!logger) {
            throw new Error('Create the logger before logging');
        }
        for (const [level, message] of messages) {
            log(logger, level, message);
        }
    }

    $createLogger(file: UriComponents, options?: ILoggerOptions): Promise<void> {
        return asPromise(() => {
            this.loggerService.createLogger(URI.revive(file), options);
        });
    }

    $registerLogger(logResource: UriDto<ILoggerResource>): Promise<void> {
        return asPromise(() => {
            this.loggerService.registerLogger({ ...logResource, resource: URI.revive(logResource.resource) });
        });
    }

    $deregisterLogger(resource: UriComponents): Promise<void> {
        return asPromise(() => {
            this.loggerService.deregisterLogger(URI.revive(resource));
        });
    }

    $setVisibility(resource: UriComponents, visible: boolean): Promise<void> {
        return asPromise(() => {
            this.loggerService.setVisibility(URI.revive(resource), visible);
        });
    }

    $flush(file: UriComponents): void {
        const logger = this.loggerService.getLogger(URI.revive(file));
        if (!logger) {
            throw new Error('Create the logger before flushing');
        }
        Promise.resolve(logger.flush()).catch(onUnexpectedError);
    }

    dispose(): void {
        this.disposables.dispose();
    }
}

// --- Internal commands to improve extension test runs

CommandsRegistry.registerCommand('_extensionTests.setLogLevel', function (accessor: ServicesAccessor, level: string) {
    const loggerService = accessor.get(ILoggerService);
    const environmentService = accessor.get(IEnvironmentService);

    if (environmentService.isExtensionDevelopment && !!environmentService.extensionTestsLocationURI) {
        const logLevel = parseLogLevel(level);
        if (logLevel !== undefined) {
            loggerService.setLogLevel(logLevel);
        }
    }
});

CommandsRegistry.registerCommand('_extensionTests.getLogLevel', function (accessor: ServicesAccessor) {
    const logService = accessor.get(ILogService);

    return LogLevelToString(logService.getLevel());
});

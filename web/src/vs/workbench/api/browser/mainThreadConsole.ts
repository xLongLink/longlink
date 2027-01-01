/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IRemoteConsoleLog, log } from '@vswork/core/common/console.js';
import { IEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { ILogService, isDevConsoleLogForwardingEnabled } from '@vswork/platform/log/common/log.js';

import { parseExtensionDevOptions } from '@/vs/workbench/services/extensions/common/extensionDevOptions.js';
import { extHostNamedCustomer, IExtHostContext } from '@/vs/workbench/services/extensions/common/extHostCustomers.js';
import { logRemoteEntry, logRemoteEntryIfError } from '@/vs/workbench/services/extensions/common/remoteConsoleUtil.js';
import { MainContext, MainThreadConsoleShape } from '@/vs/workbench/api/common/extHost.protocol.js';

@extHostNamedCustomer(MainContext.MainThreadConsole)
export class MainThreadConsole implements MainThreadConsoleShape {
    private readonly _logAllExtensionHostConsole: boolean;
    private readonly _logExtensionHostConsoleToLocalConsole: boolean;

    constructor(
        _extHostContext: IExtHostContext,
        @IEnvironmentService
        private readonly _environmentService: IEnvironmentService,
        @ILogService private readonly _logService: ILogService
    ) {
        const devOpts = parseExtensionDevOptions(this._environmentService);
        const isDevConsoleLogForwardingActive = !this._environmentService.isBuilt && isDevConsoleLogForwardingEnabled;
        this._logAllExtensionHostConsole = devOpts.isExtensionDevTestFromCli || isDevConsoleLogForwardingActive;
        this._logExtensionHostConsoleToLocalConsole =
            !devOpts.isExtensionDevTestFromCli && !isDevConsoleLogForwardingActive;
    }

    dispose(): void {
        //
    }

    $logExtensionHostMessage(entry: IRemoteConsoleLog): void {
        if (this._logAllExtensionHostConsole) {
            // In development scenarios, log all extension host console output to the log service.
            logRemoteEntry(this._logService, entry);
            if (this._logExtensionHostConsoleToLocalConsole) {
                log(entry, 'Extension Host');
            }
        } else {
            // Log to the log service only errors and log everything to local console
            logRemoteEntryIfError(this._logService, entry, 'Extension Host');
            log(entry, 'Extension Host');
        }
    }
}

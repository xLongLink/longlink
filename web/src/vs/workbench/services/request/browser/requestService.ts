/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@/vs/base/common/cancellation.js';
import { localize } from '@/vs/nls.js';
import { IRequestContext, IRequestOptions } from '@/vs/base/parts/request/common/request.js';
import { request } from '@/vs/base/parts/request/common/requestImpl.js';
import { ServicesAccessor } from '@/vs/editor/browser/editorExtensions.js';
import { CommandsRegistry } from '@/vs/platform/commands/common/commands.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { ILoggerService } from '@/vs/platform/log/common/log.js';
import { LogService } from '@/vs/platform/log/common/logService.js';
import {
    AbstractRequestService,
    AuthInfo,
    Credentials,
    IRequestService
} from '@/vs/platform/request/common/request.js';

import { windowLogGroup } from '@/vs/workbench/services/log/common/logConstants.js';

export class BrowserRequestService extends AbstractRequestService implements IRequestService {
    declare readonly _serviceBrand: undefined;

    constructor(
        @IConfigurationService
        private readonly configurationService: IConfigurationService,
        @ILoggerService loggerService: ILoggerService
    ) {
        const logger = loggerService.createLogger(`network`, {
            name: localize('network', 'Network'),
            group: windowLogGroup
        });
        const logService = new LogService(logger);
        super(logService);
        this._register(logger);
        this._register(logService);
    }

    async request(options: IRequestOptions, token: CancellationToken): Promise<IRequestContext> {
        if (!options.proxyAuthorization) {
            options.proxyAuthorization =
                this.configurationService.inspect<string>('http.proxyAuthorization').userLocalValue;
        }
        return this.logAndRequest(options, () => request(options, token, () => navigator.onLine));
    }

    resolveProxy(_url: string): Promise<string | undefined> {
        return Promise.resolve(undefined); // not implemented in the web
    }

    lookupAuthorization(_authInfo: AuthInfo): Promise<Credentials | undefined> {
        return Promise.resolve(undefined); // not implemented in the web
    }

    lookupKerberosAuthorization(_url: string): Promise<string | undefined> {
        return Promise.resolve(undefined); // not implemented in the web
    }

    loadCertificates(): Promise<string[]> {
        return Promise.resolve([]); // not implemented in the web
    }
}

// --- Internal commands to help authentication for extensions

CommandsRegistry.registerCommand(
    '_workbench.fetchJSON',
    async function (accessor: ServicesAccessor, url: string, method: string) {
        const result = await fetch(url, { method, headers: { Accept: 'application/json' } });

        if (result.ok) {
            return result.json();
        } else {
            throw new Error(result.statusText);
        }
    }
);

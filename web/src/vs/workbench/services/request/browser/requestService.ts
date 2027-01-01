/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { localize } from '@vswork/core/nls.js';
import { IRequestContext, IRequestOptions } from '@vswork/core/parts/request/common/request.js';
import { request } from '@vswork/core/parts/request/common/requestImpl.js';
import { ServicesAccessor } from '@vswork/editor/browser/editorExtensions.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ILoggerService } from '@vswork/platform/log/common/log.js';
import { LogService } from '@vswork/platform/log/common/logService.js';
import {
    AbstractRequestService,
    AuthInfo,
    Credentials,
    IRequestService
} from '@vswork/platform/request/common/request.js';
import { RequestChannelClient } from '@vswork/platform/request/common/requestIpc.js';

import { windowLogGroup } from '@/vs/workbench/services/log/common/logConstants.js';
import { IRemoteAgentConnection, IRemoteAgentService } from '@/vs/workbench/services/remote/common/remoteAgentService.js';

export class BrowserRequestService extends AbstractRequestService implements IRequestService {
    declare readonly _serviceBrand: undefined;

    constructor(
        @IRemoteAgentService
        private readonly remoteAgentService: IRemoteAgentService,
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
        try {
            if (!options.proxyAuthorization) {
                options.proxyAuthorization =
                    this.configurationService.inspect<string>('http.proxyAuthorization').userLocalValue;
            }
            const context = await this.logAndRequest(options, () => request(options, token, () => navigator.onLine));

            const connection = this.remoteAgentService.getConnection();
            if (connection && context.res.statusCode === 405) {
                return this._makeRemoteRequest(connection, options, token);
            }
            return context;
        } catch (error) {
            const connection = this.remoteAgentService.getConnection();
            if (connection) {
                return this._makeRemoteRequest(connection, options, token);
            }
            throw error;
        }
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

    private _makeRemoteRequest(
        connection: IRemoteAgentConnection,
        options: IRequestOptions,
        token: CancellationToken
    ): Promise<IRequestContext> {
        return connection.withChannel('request', (channel) =>
            new RequestChannelClient(channel).request(options, token)
        );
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

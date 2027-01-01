/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { bufferToStream, streamToBuffer, VSBuffer } from '@vswork/core/common/buffer.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Event } from '@vswork/core/common/event.js';
import { IChannel, IServerChannel } from '@vswork/core/parts/ipc/common/ipc.js';
import { IHeaders, IRequestContext, IRequestOptions } from '@vswork/core/parts/request/common/request.js';

import { AuthInfo, Credentials, IRequestCompleteEvent, IRequestService } from '@/vs/platform/request/common/request.js';

type RequestResponse = [{ headers: IHeaders; statusCode?: number }, VSBuffer, IRequestContext['timings']?];

export class RequestChannel implements IServerChannel {
    constructor(private readonly service: IRequestService) {}

    listen<T>(_context: unknown, _event: string): Event<T> {
        throw new Error('Invalid listen');
    }

    call<T>(context: unknown, command: string, args?: unknown, token?: CancellationToken): Promise<T>;
    call(
        context: unknown,
        ...[command, args, token = CancellationToken.None]:
            | ['request', [IRequestOptions], CancellationToken?]
            | ['resolveProxy' | 'lookupKerberosAuthorization', [string]]
            | ['lookupAuthorization', [AuthInfo]]
            | ['loadCertificates']
    ): Promise<unknown> {
        switch (command) {
            case 'request':
                return this.service.request(args[0], token).then(async ({ res, stream, timings }) => {
                    const buffer = await streamToBuffer(stream);
                    return [
                        { statusCode: res.statusCode, headers: res.headers },
                        buffer,
                        timings
                    ] satisfies RequestResponse;
                });
            case 'resolveProxy':
                return this.service.resolveProxy(args[0]);
            case 'lookupAuthorization':
                return this.service.lookupAuthorization(args[0]);
            case 'lookupKerberosAuthorization':
                return this.service.lookupKerberosAuthorization(args[0]);
            case 'loadCertificates':
                return this.service.loadCertificates();
            default:
                throw new Error('Invalid call');
        }
    }
}

export class RequestChannelClient implements IRequestService {
    declare readonly _serviceBrand: undefined;

    readonly onDidCompleteRequest = Event.None as Event<IRequestCompleteEvent>;

    constructor(private readonly channel: IChannel) {}

    async request(options: IRequestOptions, token: CancellationToken): Promise<IRequestContext> {
        const [res, buffer, timings] = await this.channel.call<RequestResponse>('request', [options], token);
        return { res, stream: bufferToStream(buffer), ...(timings ? { timings } : {}) };
    }

    async resolveProxy(url: string): Promise<string | undefined> {
        return this.channel.call<string | undefined>('resolveProxy', [url]);
    }

    async lookupAuthorization(authInfo: AuthInfo): Promise<Credentials | undefined> {
        return this.channel.call<{ username: string; password: string } | undefined>('lookupAuthorization', [authInfo]);
    }

    async lookupKerberosAuthorization(url: string): Promise<string | undefined> {
        return this.channel.call<string | undefined>('lookupKerberosAuthorization', [url]);
    }

    async loadCertificates(): Promise<string[]> {
        return this.channel.call<string[]>('loadCertificates');
    }
}

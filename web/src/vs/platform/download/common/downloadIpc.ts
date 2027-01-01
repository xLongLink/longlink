/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI, UriComponents } from '@vswork/core/common/uri.js';
import { IURITransformer } from '@vswork/core/common/uriIpc.js';
import { IChannel, IServerChannel } from '@vswork/core/parts/ipc/common/ipc.js';

import { IDownloadService } from '@/vs/platform/download/common/download.js';

export class DownloadServiceChannel implements IServerChannel {
    constructor(private readonly service: IDownloadService) {}

    listen(): never {
        throw new Error('Invalid listen');
    }

    call<T>(context: unknown, command: string, args: unknown): Promise<T>;
    call(context: unknown, command: string, args: [UriComponents, UriComponents, string?]): Promise<void> {
        switch (command) {
            case 'download':
                return this.service.download(URI.revive(args[0]), URI.revive(args[1]), args[2] ?? 'downloadIpc');
        }
        throw new Error('Invalid call');
    }
}

export class DownloadServiceChannelClient implements IDownloadService {
    declare readonly _serviceBrand: undefined;

    constructor(
        private channel: IChannel,
        private getUriTransformer: () => IURITransformer | null
    ) {}

    async download(from: URI, to: URI, _callSite?: string): Promise<void> {
        const uriTransformer = this.getUriTransformer();
        if (uriTransformer) {
            from = uriTransformer.transformOutgoingURI(from);
            to = uriTransformer.transformOutgoingURI(to);
        }
        await this.channel.call('download', [from, to]);
    }
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';

import { ApiRequestOptions, IApiRequestProvider } from '@/vs/platform/github/common/client/request.js';
import { pathSegment } from '@/vs/platform/github/common/client/routing.js';
import { parse } from '@/vs/platform/github/common/client/schema.js';
import { CreateGistRequest, Gist, IGistsClient } from '@/vs/platform/github/common/gists/gists.js';

export class GistsClient implements IGistsClient {
    constructor(private readonly _provider: IApiRequestProvider) {}

    async get(gistId: string, cancellationToken: CancellationToken, options?: ApiRequestOptions): Promise<Gist> {
        const response = await this._provider.request(
            { domain: 'gists', method: 'GET', path: `/gists/${pathSegment(gistId)}`, expectedStatus: 200, options },
            cancellationToken,
            parseGist
        );
        return response.data;
    }

    async create(
        request: CreateGistRequest,
        cancellationToken: CancellationToken,
        options?: ApiRequestOptions
    ): Promise<Gist> {
        const response = await this._provider.request(
            {
                domain: 'gists',
                method: 'POST',
                path: '/gists',
                body: request,
                authentication: 'required',
                expectedStatus: 201,
                options
            },
            cancellationToken,
            parseGist
        );
        return response.data;
    }
}

const parseGist = parse.copyObject<Gist>({
    id: parse.nonEmptyString,
    html_url: parse.nonEmptyString,
    files: parse.dictionary(
        parse.copyObject({ truncated: parse.boolean, content: parse.string, encoding: parse.oneOf('utf-8', 'base64') })
    )
});

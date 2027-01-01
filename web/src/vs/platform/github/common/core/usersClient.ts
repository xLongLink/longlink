/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';

import { mergeArrayPages } from '@/vs/platform/github/common/client/pagination.js';
import { ApiPaginationOptions, ApiRequestOptions } from '@/vs/platform/github/common/client/request.js';
import { pathSegment, withQuery } from '@/vs/platform/github/common/client/routing.js';
import { parse } from '@/vs/platform/github/common/client/schema.js';
import { PageOptions } from '@/vs/platform/github/common/client/types.js';
import { accountSchema, CoreClient } from '@/vs/platform/github/common/core/coreClient.js';
import { IUsersClient, User, UserEmail } from '@/vs/platform/github/common/core/users.js';

export class UsersClient implements IUsersClient {
    constructor(private readonly _client: CoreClient) {}

    async getAuthenticated(cancellationToken: CancellationToken, options?: ApiRequestOptions): Promise<User> {
        return this._client.request(
            { domain: 'users', method: 'GET', path: '/user', authentication: 'required', expectedStatus: 200, options },
            cancellationToken,
            parseUser
        );
    }

    async get(username: string, cancellationToken: CancellationToken, options?: ApiRequestOptions): Promise<User> {
        return this._client.request(
            {
                domain: 'users',
                method: 'GET',
                path: `/users/${pathSegment(username)}`,
                authentication: 'optional',
                expectedStatus: 200,
                options
            },
            cancellationToken,
            parseUser
        );
    }

    async listEmails(
        cancellationToken: CancellationToken,
        options?: ApiPaginationOptions<PageOptions>
    ): Promise<readonly UserEmail[]> {
        const { query, ...requestOptions } = options ?? {};
        return this._client.requestPages(
            {
                domain: 'users',
                method: 'GET',
                path: withQuery('/user/emails', { ...query }),
                authentication: 'required',
                expectedStatus: 200,
                options: requestOptions
            },
            cancellationToken,
            parseEmails,
            mergeArrayPages
        );
    }
}

const parseUser = parse.object<User>({
    ...accountSchema,
    name: parse.nullable(parse.string),
    email: parse.nullable(parse.string),
    bio: parse.nullable(parse.string),
    location: parse.nullable(parse.string)
});

const parseEmails = parse.arrayOf(
    parse.object<UserEmail>({
        email: parse.string,
        primary: parse.boolean,
        verified: parse.boolean,
        visibility: parse.nullable(parse.string)
    })
);

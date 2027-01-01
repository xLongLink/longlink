/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, IDisposable } from '@vswork/core/common/lifecycle.js';

import { IApiRequestProvider } from '@/vs/platform/github/common/client/request.js';
import { ContentClient } from '@/vs/platform/github/common/content/contentClient.js';
import { CoreClient } from '@/vs/platform/github/common/core/coreClient.js';
import { OrganizationsClient } from '@/vs/platform/github/common/core/organizationsClient.js';
import { SearchClient } from '@/vs/platform/github/common/core/searchClient.js';
import { GistsClient } from '@/vs/platform/github/common/gists/gistsClient.js';
import { GitHubRequestError } from '@/vs/platform/github/common/githubTypes.js';
import { IGitHubAnonymousClient } from '@/vs/platform/github/common/anonymous/anonymous.js';

export class AnonymousClient extends Disposable implements IGitHubAnonymousClient {
    readonly content: IGitHubAnonymousClient['content'];
    readonly gist: IGitHubAnonymousClient['gist'];
    readonly search: IGitHubAnonymousClient['search'];
    readonly organizations: IGitHubAnonymousClient['organizations'];

    constructor(provider: IApiRequestProvider, rawContent: IApiRequestProvider | undefined, lifetime: IDisposable) {
        super();
        this._register(lifetime);
        this.content = new ContentClient(provider, rawContent);
        const gist = new GistsClient(provider);
        this.gist = { get: (gistId, cancellationToken, options) => gist.get(gistId, cancellationToken, options) };
        const core = new CoreClient(provider, {
            request: () =>
                Promise.reject(
                    new GitHubRequestError('GitHub GraphQL requests require an authenticated client', 'authentication')
                )
        });
        const search = new SearchClient(core);
        this.search = {
            issues: (query, cancellationToken, options) => search.issues(query, cancellationToken, options)
        };
        const organizations = new OrganizationsClient(core);
        this.organizations = {
            get: (org, cancellationToken, options) => organizations.get(org, cancellationToken, options)
        };
    }
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDisposable } from '@vswork/core/common/lifecycle.js';

import { IContentClient } from '@/vs/platform/github/common/content/content.js';
import { IOrganizationsClient } from '@/vs/platform/github/common/core/organizations.js';
import { ISearchClient } from '@/vs/platform/github/common/core/search.js';
import { IGistsClient } from '@/vs/platform/github/common/gists/gists.js';

/** A disposable client for public GitHub data. Cancelling acquisition does not dispose an acquired client. */
export interface IGitHubAnonymousClient extends IDisposable {
    /** Read access to repository files, directories, and Git objects. */
    readonly content: IContentClient;
    /** Retrieval of gists. */
    readonly gist: Pick<IGistsClient, 'get'>;
    /** Issue search, excluding pull requests. */
    readonly search: Pick<ISearchClient, 'issues'>;
    /** Public organization profiles. */
    readonly organizations: Pick<IOrganizationsClient, 'get'>;
}

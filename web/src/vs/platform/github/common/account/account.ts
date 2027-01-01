/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@vswork/core/common/event.js';

import { IGitHubAnonymousClient } from '@/vs/platform/github/common/anonymous/anonymous.js';
import { IActionsClient } from '@/vs/platform/github/common/core/actions.js';
import { IChecksClient } from '@/vs/platform/github/common/core/checks.js';
import { IIssuesClient } from '@/vs/platform/github/common/core/issues.js';
import { INotificationsClient } from '@/vs/platform/github/common/core/notifications.js';
import { IOrganizationsClient } from '@/vs/platform/github/common/core/organizations.js';
import { IPullRequestsClient } from '@/vs/platform/github/common/core/pullRequests.js';
import { IRepositoriesClient } from '@/vs/platform/github/common/core/repositories.js';
import { IReviewsClient } from '@/vs/platform/github/common/core/reviews.js';
import { ISearchClient } from '@/vs/platform/github/common/core/search.js';
import { IUsersClient } from '@/vs/platform/github/common/core/users.js';
import { IGistsClient } from '@/vs/platform/github/common/gists/gists.js';
import { GitHubAuthorizationContext } from '@/vs/platform/github/common/githubTypes.js';

/** A disposable GitHub client bound to a fixed authorization grant. */
export interface IGitHubAccountClient extends IGitHubAnonymousClient {
    /** The authorization grant used for this client's authenticated requests. */
    readonly authorization: GitHubAuthorizationContext;
    /** Fires when an authorization or account change makes this client unusable. */
    readonly onDidInvalidate: Event<void>;
    /** Fires when credentials for the selected grant are replaced or invalidated. */
    readonly onDidChangeCredentials: Event<void>;
    /** Gist retrieval and creation. */
    readonly gist: IGistsClient;
    /** Repository, issue, and pull request search. */
    readonly search: ISearchClient;
    /** Workflow runs, jobs, log URLs, reruns, and cancellation. */
    readonly actions: IActionsClient;
    /** Check runs, suites, annotations, and commit statuses. */
    readonly checks: IChecksClient;
    /** Issues, conversation comments, labels, milestones, assignees, and reactions. */
    readonly issues: IIssuesClient;
    /** Notification threads and their read/done state. */
    readonly notifications: INotificationsClient;
    /** Organizations, memberships, teams, and team members. */
    readonly organizations: IOrganizationsClient;
    /** Pull request lifecycle, diffs, merges, auto-merge, and merge queues. */
    readonly pullRequests: IPullRequestsClient;
    /** Repositories, branches, protection rules, commits, and comparisons. */
    readonly repositories: IRepositoriesClient;
    /** Pull request reviews, inline comments, threads, and file-viewed state. */
    readonly reviews: IReviewsClient;
    /** User profiles and the authenticated user's email addresses. */
    readonly users: IUsersClient;
}

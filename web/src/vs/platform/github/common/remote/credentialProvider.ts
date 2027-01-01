/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken, CancellationTokenSource } from '@vswork/core/common/cancellation.js';
import { isCancellationError } from '@vswork/core/common/errors.js';
import { Emitter } from '@vswork/core/common/event.js';
import { Disposable, DisposableStore } from '@vswork/core/common/lifecycle.js';
import { scopesMatch } from '@vswork/core/common/oauth.js';
import { IChannel } from '@vswork/core/parts/ipc/common/ipc.js';

import { parse } from '@/vs/platform/github/common/client/schema.js';
import { normalizeReadApiBaseUri } from '@/vs/platform/github/common/githubEndpoints.js';
import {
    GitHubAuthorizationContext,
    GitHubClientOptions,
    GitHubCredentialChange,
    GitHubRequestError,
    IGitHubCredentialProvider
} from '@/vs/platform/github/common/githubTypes.js';
import { parseAuthorization } from '@/vs/platform/github/common/remote/ipc.js';
import { parseClientResponse } from '@/vs/platform/github/common/remote/serialization.js';

export class RemoteGitHubCredentialProvider extends Disposable implements IGitHubCredentialProvider {
    private readonly _onDidChange = this._register(new Emitter<GitHubCredentialChange>());
    readonly onDidChange = this._onDidChange.event;

    private readonly _onDidChangeToken = this._register(new Emitter<GitHubCredentialChange>());
    readonly onDidChangeToken = this._onDidChangeToken.event;

    constructor(private readonly channel: IChannel) {
        super();
        this._register(
            channel.listen<unknown>('onDidChange')((change) => this._onDidChange.fire(parseCredentialChange(change)))
        );
        this._register(
            channel.listen<unknown>('onDidChangeToken')((change) =>
                this._onDidChangeToken.fire(parseCredentialChange(change))
            )
        );
    }

    async resolveClient(
        authorization: GitHubAuthorizationContext,
        cancellationToken: CancellationToken
    ): Promise<GitHubClientOptions> {
        const options = await this.call('resolveClient', authorization, cancellationToken, parseClientOptions);

        const resolved = options.authorization;
        if (
            resolved.providerId !== authorization.providerId ||
            resolved.sessionId !== authorization.sessionId ||
            !resolved.accountId ||
            (authorization.accountId !== undefined && resolved.accountId !== authorization.accountId) ||
            resolved.authorizationServer !== authorization.authorizationServer ||
            !scopesMatch(resolved.scopes, authorization.scopes)
        ) {
            throw new GitHubRequestError('GitHub credential callback returned a different grant', 'authentication');
        }

        const apiBaseUri = normalizeReadApiBaseUri(options.apiBaseUri);
        const graphQlUri = normalizeReadApiBaseUri(options.graphQlUri);
        if (new URL(apiBaseUri).origin !== new URL(graphQlUri).origin) {
            throw new GitHubRequestError('GitHub credential callback returned mismatched endpoints', 'validation');
        }

        return { authorization: resolved, apiBaseUri, graphQlUri };
    }

    async getToken(
        authorization: GitHubAuthorizationContext,
        cancellationToken: CancellationToken
    ): Promise<string | undefined> {
        const lifetime = new DisposableStore();
        const controller = lifetime.add(new CancellationTokenSource());
        const combinedToken = CancellationToken.any([cancellationToken, controller.token], lifetime);
        let cancellationError: GitHubRequestError | undefined;
        lifetime.add(
            this.onDidChangeToken((change) => {
                if (
                    change.providerId === authorization.providerId &&
                    (!change.sessionIds || change.sessionIds.includes(authorization.sessionId))
                ) {
                    if (!combinedToken.isCancellationRequested) {
                        cancellationError = new GitHubRequestError(
                            'GitHub token changed during credential resolution',
                            'authentication'
                        );
                        controller.cancel();
                    }
                }
            })
        );

        try {
            return await this.call('getToken', authorization, combinedToken, parse.optional(parse.nonEmptyString));
        } catch (error) {
            throw isCancellationError(error) ? (cancellationError ?? error) : error;
        } finally {
            lifetime.dispose();
        }
    }

    private async call<T>(
        command: string,
        authorization: GitHubAuthorizationContext,
        cancellationToken: CancellationToken,
        parser: parse.Parser<T>
    ): Promise<T> {
        try {
            CancellationToken.throwIfCanceled(cancellationToken);
            const response = await this.channel.call(command, authorization, cancellationToken);
            CancellationToken.throwIfCanceled(cancellationToken);
            return parseClientResponse(response, parser);
        } catch (error) {
            CancellationToken.throwIfCanceled(cancellationToken);
            throw error;
        }
    }
}

const parseClientOptions = parse.object<GitHubClientOptions>({
    authorization: parseAuthorization,
    apiBaseUri: parse.nonEmptyString,
    graphQlUri: parse.nonEmptyString
});

const parseCredentialChange = parse.object<GitHubCredentialChange>({
    providerId: parse.nonEmptyString,
    sessionIds: parse.optional(parse.arrayOf(parse.nonEmptyString))
});

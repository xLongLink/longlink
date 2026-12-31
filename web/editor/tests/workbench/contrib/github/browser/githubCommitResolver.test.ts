/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise, timeout } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Event } from '@vswork/core/common/event.js';
import { ImmortalReference, toDisposable } from '@vswork/core/common/lifecycle.js';
import { constObservable } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { GitHubCommit } from '@vswork/platform/github/common/githubQueryService.js';
import { IGitHubClient } from '@vswork/platform/github/common/githubService.js';
import { ILogService, NullLogService } from '@vswork/platform/log/common/log.js';

import { GitHubCommitResolver } from '../../../../../../src/vs/workbench/contrib/github/browser/githubCommitResolver.js';
import { IWorkbenchGitHubService } from '../../../../../../src/vs/workbench/services/github/common/githubService.js';

suite('GitHubCommitResolver', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    for (const reason of ['dispose', 'remove'] as const) {
        test(`releases a client acquired after its entry is ${reason === 'dispose' ? 'disposed' : 'removed'}`, async () => {
            let released = 0;
            let credentialCalls = 0;
            const release = store.add(toDisposable(() => released++));
            const client = upcastPartial<IGitHubClient>({
                credentials: upcastPartial<IGitHubClient['credentials']>({
                    getCredential: (cancellationToken) =>
                        asPromise(() => {
                            credentialCalls++;
                            CancellationToken.throwIfCanceled(cancellationToken);
                            throw new Error('Unexpected credential lookup');
                        })
                })
            });
            const service = upcastPartial<IWorkbenchGitHubService>({
                onDidChangeDefaultClient: Event.None,
                acquireDefaultAccountClient: () =>
                    asPromise(() => ({ object: client, dispose: () => release.dispose() }))
            });
            const resolver = store.add(new GitHubCommitResolver(service, new NullLogService()));
            resolver.get({
                owner: 'owner',
                repo: 'repo',
                sha: 'abc',
                resource: URI.parse('https://github.com/owner/repo/commit/abc')
            });
            if (reason === 'dispose') {
                resolver.dispose();
            } else {
                resolver.retain([]);
            }
            await timeout(0);
            assert.deepStrictEqual({ released, credentialCalls }, { released: 1, credentialCalls: 0 });
        });
    }

    test('retries credential resolution after a transient failure', async () => {
        let credentialCalls = 0;
        const commit: GitHubCommit = {
            sha: 'abc123',
            message: 'Fix hover',
            url: 'https://github.com/microsoft/vscode/commit/abc123',
            author: { login: 'octocat' },
            committedAt: '2026-09-23T00:00:00Z'
        };
        const client = upcastPartial<IGitHubClient>({
            credentials: upcastPartial<IGitHubClient['credentials']>({
                onDidInvalidate: Event.None,
                getCredential: (cancellationToken) =>
                    asPromise(() => {
                        credentialCalls++;
                        if (credentialCalls === 1) {
                            throw new Error('offline');
                        }
                        return {
                            account: { host: 'github.com', accountId: 'test' },
                            token: 'token',
                            generation: 1,
                            cancellationToken
                        };
                    })
            }),
            query: upcastPartial<IGitHubClient['query']>({
                subscribeCommit: (ref) =>
                    upcastPartial({
                        resource: { ref, state: constObservable({ status: 'ready', complete: true, value: commit }) },
                        update: () => {},
                        refresh: async () => {},
                        dispose: () => {}
                    })
            })
        });
        const gitHubService = upcastPartial<IWorkbenchGitHubService>({
            onDidChangeDefaultClient: Event.None,
            acquireDefaultAccountClient: () => asPromise(() => new ImmortalReference(client))
        });
        const warnings: string[] = [];
        const logService = upcastPartial<ILogService>({ warn: (message) => warnings.push(String(message)) });
        const resolver = store.add(new GitHubCommitResolver(gitHubService, logService));
        const target = { owner: 'microsoft', repo: 'vscode', sha: 'abc123', resource: URI.parse(commit.url) };

        const value = resolver.get(target);
        await timeout(0);
        resolver.get(target);
        await timeout(0);

        assert.deepStrictEqual(
            { credentialCalls, resolvedSha: value.get()?.sha, warnings },
            {
                credentialCalls: 2,
                resolvedSha: 'abc123',
                warnings: ['[GitHubCommitResolver] Failed to resolve GitHub credentials']
            }
        );
    });
});

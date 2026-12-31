/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';

import { asPromise, timeout } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { IDefaultAccount } from '@vswork/core/common/defaultAccount.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { IDisposable, ImmortalReference, toDisposable } from '@vswork/core/common/lifecycle.js';
import { observableValue } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import {
    ILinkPresentationProvider,
    ILinkPresentationProviderRegistration,
    ILinkPresentationService
} from '@vswork/platform/dataChannel/common/dataChannel.js';
import { IDefaultAccountService } from '@vswork/platform/defaultAccount/common/defaultAccount.js';
import {
    FragmentState,
    PullRequestCore,
    PullRequestSnapshot
} from '@vswork/platform/github/common/githubPullRequestService.js';
import { GitHubIssue, GitHubRepository } from '@vswork/platform/github/common/githubQueryService.js';
import { IGitHubClient } from '@vswork/platform/github/common/githubService.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';

import { GitHubLinkPresentationContribution } from '../../../../../../src/vs/workbench/contrib/github/browser/githubLinkPresentation.contribution.js';
import { IWorkbenchGitHubService } from '../../../../../../src/vs/workbench/services/github/common/githubService.js';

suite('GitHub link presentations', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('releases a client acquired after its watcher is disposed', async () => {
        let released = 0;
        let credentialCalls = 0;
        const release = store.add(toDisposable(() => released++));
        const client = new (class extends mock<IGitHubClient>() {
            override readonly credentials = new (class extends mock<IGitHubClient['credentials']>() {
                override getCredential(cancellationToken: CancellationToken): Promise<never> {
                    return asPromise(() => {
                        credentialCalls++;
                        CancellationToken.throwIfCanceled(cancellationToken);
                        throw new Error('Unexpected credential lookup');
                    });
                }
            })();
        })();
        const service = new (class extends mock<IWorkbenchGitHubService>() {
            override readonly onDidChangeDefaultClient = Event.None;
            override acquireDefaultAccountClient() {
                return asPromise(() => {
                    return { object: client, dispose: () => release.dispose() };
                });
            }
        })();
        const links = new TestLinkPresentationService();
        store.add(
            new GitHubLinkPresentationContribution(
                service,
                links,
                new (class extends mock<IDefaultAccountService>() {
                    override readonly onDidChangeDefaultAccount = Event.None;
                    override resolveGitHubUrl(path: string) {
                        return `https://github.com/${path}`;
                    }
                })(),
                new NullLogService()
            )
        );
        const watcher = store.add(links.createWatcher(URI.parse('https://github.com/owner/repo/issues/1')));
        watcher.dispose();
        await timeout(0);
        assert.deepStrictEqual({ released, credentialCalls }, { released: 1, credentialCalls: 0 });
    });

    test('maps shared GitHub resources to accessible link presentations', async () => {
        const linkPresentationService = new TestLinkPresentationService();
        const hydrationBatches: string[][] = [];
        store.add(
            new GitHubLinkPresentationContribution(
                createGitHubService((resources) => hydrationBatches.push(resources.map((resource) => resource.kind))),
                linkPresentationService,
                new (class extends mock<IDefaultAccountService>() {
                    override readonly onDidChangeDefaultAccount = Event.None;
                    override resolveGitHubUrl(path: string): string {
                        return `https://github.com/${path}`;
                    }
                })(),
                new NullLogService()
            )
        );

        const resources = [
            URI.parse('https://github.com/microsoft/vscode'),
            URI.parse('https://github.com/microsoft/vscode/issues/7'),
            URI.parse('https://github.com/microsoft/vscode/pull/8')
        ];
        const watchers = resources.map((resource) => store.add(linkPresentationService.createWatcher(resource)));
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();

        assert.deepStrictEqual(
            { hydrationBatches, presentations: watchers.map((watcher) => watcher.presentation.get()) },
            {
                hydrationBatches: [['repository', 'issue']],
                presentations: [
                    {
                        kind: 'repository',
                        detail: 'TypeScript · 170k stars',
                        tooltip: 'microsoft/vscode',
                        ariaLabel: 'GitHub repository microsoft slash vscode'
                    },
                    {
                        kind: 'issue',
                        title: 'Issue title',
                        reference: '#7',
                        status: { kind: 'notPlanned', label: 'Not planned' },
                        tooltip: 'microsoft/vscode#7 · Not planned',
                        ariaLabel: 'Issue microsoft slash vscode number 7, Not planned: Issue title'
                    },
                    {
                        kind: 'pullRequest',
                        title: 'Pull request title',
                        reference: '#8',
                        status: { kind: 'open', label: 'Open' },
                        secondaryStatus: { kind: 'error', label: 'Checks failed' },
                        tooltip: 'microsoft/vscode#8 · Open · Checks failed',
                        ariaLabel:
                            'Pull request microsoft slash vscode number 8, Open, Checks failed: Pull request title'
                    }
                ]
            }
        );
    });

    test('re-registers providers when the default account changes', () => {
        const linkPresentationService = new TestLinkPresentationService();
        const onDidChangeDefaultAccount = store.add(new Emitter<IDefaultAccount | null>());
        let authority = 'github.com';
        store.add(
            new GitHubLinkPresentationContribution(
                createGitHubService(() => {}),
                linkPresentationService,
                new (class extends mock<IDefaultAccountService>() {
                    override readonly onDidChangeDefaultAccount = onDidChangeDefaultAccount.event;
                    override resolveGitHubUrl(path: string): string {
                        return `https://${authority}/${path}`;
                    }
                })(),
                new NullLogService()
            )
        );

        const before = linkPresentationService.hasProvider(URI.parse('https://github.com/microsoft/vscode/issues/1'));
        authority = 'github.example.com';
        onDidChangeDefaultAccount.fire(null);

        assert.deepStrictEqual(
            {
                before,
                oldAuthority: linkPresentationService.hasProvider(
                    URI.parse('https://github.com/microsoft/vscode/issues/1')
                ),
                newAuthority: linkPresentationService.hasProvider(
                    URI.parse('https://github.example.com/microsoft/vscode/issues/1')
                )
            },
            { before: true, oldAuthority: false, newAuthority: true }
        );
    });

    test('removes link presentations when the enterprise URL becomes unavailable', () => {
        const linkPresentationService = new TestLinkPresentationService();
        const onDidChangeDefaultAccount = store.add(new Emitter<IDefaultAccount | null>());
        let baseUrl: string | undefined = 'https://github.example.com/';
        store.add(
            new GitHubLinkPresentationContribution(
                createGitHubService(() => {}),
                linkPresentationService,
                new (class extends mock<IDefaultAccountService>() {
                    override readonly onDidChangeDefaultAccount = onDidChangeDefaultAccount.event;
                    override resolveGitHubUrl(path: string): string | undefined {
                        return baseUrl ? `${baseUrl}${path}` : undefined;
                    }
                })(),
                new NullLogService()
            )
        );

        const enterpriseResource = URI.parse('https://github.example.com/microsoft/vscode/issues/1');
        const before = linkPresentationService.hasProvider(enterpriseResource);
        baseUrl = undefined;
        onDidChangeDefaultAccount.fire(null);

        assert.deepStrictEqual(
            {
                before,
                enterprise: linkPresentationService.hasProvider(enterpriseResource),
                public: linkPresentationService.hasProvider(URI.parse('https://github.com/microsoft/vscode/issues/1'))
            },
            { before: true, enterprise: false, public: false }
        );
    });

    test('presents a closed draft pull request as closed', async () => {
        const linkPresentationService = new TestLinkPresentationService();
        store.add(
            new GitHubLinkPresentationContribution(
                createGitHubService(() => {}, undefined, {
                    value: {
                        repositoryNameWithOwner: 'microsoft/vscode',
                        number: 8,
                        title: 'Pull request title',
                        url: 'https://github.com/microsoft/vscode/pull/8',
                        state: 'closed',
                        draft: true,
                        headSha: 'head',
                        headRef: 'feature',
                        baseSha: 'base',
                        baseRef: 'main'
                    },
                    status: 'ready',
                    complete: true
                }),
                linkPresentationService,
                new (class extends mock<IDefaultAccountService>() {
                    override readonly onDidChangeDefaultAccount = Event.None;
                    override resolveGitHubUrl(path: string): string {
                        return `https://github.com/${path}`;
                    }
                })(),
                new NullLogService()
            )
        );

        const watcher = store.add(
            linkPresentationService.createWatcher(URI.parse('https://github.com/microsoft/vscode/pull/8'))
        );
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();

        assert.deepStrictEqual(watcher.presentation.get()?.status, { kind: 'closed', label: 'Closed' });
    });
});

class TestLinkPresentationService extends mock<ILinkPresentationService>() {
    private readonly _providers: {
        readonly registration: ILinkPresentationProviderRegistration;
        readonly provider: ILinkPresentationProvider;
    }[] = [];

    override registerLinkPresentationProvider(
        registration: ILinkPresentationProviderRegistration,
        provider: ILinkPresentationProvider
    ): IDisposable {
        if (this._providers.some((candidate) => candidate.registration.id === registration.id)) {
            throw new Error(`Duplicate provider '${registration.id}'.`);
        }
        const entry = { registration, provider };
        this._providers.push(entry);
        return toDisposable(() => {
            const index = this._providers.indexOf(entry);
            if (index >= 0) {
                this._providers.splice(index, 1);
            }
        });
    }

    createWatcher(resource: URI) {
        const value = resource.toString(true);
        const entry = this._providers.find((candidate) => candidate.registration.uriPattern.test(value));
        assert.ok(entry);
        return entry.provider.createLinkPresentationWatcher(resource);
    }

    hasProvider(resource: URI): boolean {
        const value = resource.toString(true);
        return this._providers.some((candidate) => candidate.registration.uriPattern.test(value));
    }
}

function createGitHubService(
    onHydrate: (resources: Parameters<IGitHubClient['query']['hydrateResources']>[0]) => void,
    getCredential: IGitHubClient['credentials']['getCredential'] = () =>
        asPromise(() => ({
            account: { host: 'api.github.com', accountId: '1' },
            token: 'token',
            generation: 1,
            cancellationToken: CancellationToken.None
        })),
    pullRequestCore?: FragmentState<PullRequestCore>
): IWorkbenchGitHubService {
    const ready = <T>(value: T): FragmentState<T> => ({ value, status: 'ready', complete: true });
    const missing: FragmentState<never> = { status: 'missing', complete: false };
    const pullRequestSnapshot: PullRequestSnapshot = {
        ref: { host: 'api.github.com', accountId: '1', owner: 'microsoft', repo: 'vscode', number: 8 },
        generation: 1,
        headGeneration: 1,
        core:
            pullRequestCore ??
            ready({
                repositoryNameWithOwner: 'microsoft/vscode',
                number: 8,
                title: 'Pull request title',
                url: 'https://github.com/microsoft/vscode/pull/8',
                state: 'open',
                draft: false,
                headSha: 'head',
                headRef: 'feature',
                baseSha: 'base',
                baseRef: 'main'
            }),
        topLevelComments: missing,
        submittedReviews: missing,
        reviewThreads: missing,
        checks: ready({
            headSha: 'head',
            checks: [
                { id: 'check', type: 'checkRun', name: 'test', status: 'COMPLETED', conclusion: 'FAILURE' },
                { id: 'status', type: 'statusContext', name: 'status', status: 'SUCCESS' }
            ],
            requirednessComplete: true,
            expectedSuites: [],
            expectedSuitesComplete: true
        }),
        mergeability: missing
    };

    const client = new (class extends mock<IGitHubClient>() {
        override readonly credentials = { onDidInvalidate: Event.None, getCredential, handleRequestError: () => {} };
        override readonly query = new (class extends mock<IGitHubClient['query']>() {
            override hydrateResources(
                resources: Parameters<IGitHubClient['query']['hydrateResources']>[0]
            ): Promise<void> {
                return asPromise(() => {
                    onHydrate(resources);
                });
            }
            override subscribeRepository(ref: Parameters<IGitHubClient['query']['subscribeRepository']>[0]) {
                return {
                    resource: {
                        ref,
                        state: observableValue(
                            'repository',
                            ready<GitHubRepository>({
                                nameWithOwner: 'microsoft/vscode',
                                language: 'TypeScript',
                                stars: 170_000
                            })
                        )
                    },
                    dispose: () => {}
                };
            }
            override subscribeIssue(ref: Parameters<IGitHubClient['query']['subscribeIssue']>[0]) {
                return {
                    resource: {
                        ref,
                        state: observableValue(
                            'issue',
                            ready<GitHubIssue>({
                                number: 7,
                                title: 'Issue title',
                                body: '',
                                url: 'https://github.com/microsoft/vscode/issues/7',
                                state: 'closed',
                                stateReason: 'not_planned',
                                author: { login: 'author' },
                                assignees: [],
                                labels: [],
                                createdAt: '2026-08-18T00:00:00Z',
                                updatedAt: '2026-08-18T00:00:00Z'
                            })
                        )
                    },
                    update: () => {},
                    refresh: async () => {},
                    dispose: () => {}
                };
            }
        })();
        override readonly pullRequests = new (class extends mock<IGitHubClient['pullRequests']>() {
            override subscribePullRequest() {
                return {
                    resource: {
                        ref: pullRequestSnapshot.ref,
                        snapshot: observableValue('pullRequest', pullRequestSnapshot)
                    },
                    update: () => {},
                    refresh: async () => {},
                    dispose: () => {}
                };
            }
        })();
    })();
    return new (class extends mock<IWorkbenchGitHubService>() {
        override readonly onDidChangeDefaultClient = Event.None;
        override acquireDefaultAccountClient() {
            return asPromise(() => {
                return new ImmortalReference(client);
            });
        }
    })();
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Sequencer } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { ResourceMap } from '@vswork/core/common/map.js';
import { waitForState } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';

import { GitRepository } from '@/vs/workbench/contrib/git/browser/gitService.js';
import {
    GitBranch,
    GitChange,
    GitCommitOptions,
    GitRef,
    GitRefQuery,
    GitRefType,
    GitRepositoryState,
    IGitExtensionDelegate,
    IGitRepository,
    IGitService
} from '@/vs/workbench/contrib/git/common/gitService.js';
import { extHostNamedCustomer, IExtHostContext } from '@/vs/workbench/services/extensions/common/extHostCustomers.js';
import {
    ExtHostContext,
    ExtHostGitExtensionShape,
    GitRefTypeDto,
    GitRepositoryStateDto,
    MainContext,
    MainThreadGitExtensionShape
} from '@/vs/workbench/api/common/extHost.protocol.js';

function toGitRefType(type: GitRefTypeDto): GitRefType {
    switch (type) {
        case GitRefTypeDto.Head:
            return GitRefType.Head;
        case GitRefTypeDto.RemoteHead:
            return GitRefType.RemoteHead;
        case GitRefTypeDto.Tag:
            return GitRefType.Tag;
        default:
            throw new Error(`Unknown GitRefType: ${String(type)}`);
    }
}

function toGitRepositoryState(dto: GitRepositoryStateDto | undefined): GitRepositoryState {
    return {
        HEAD: dto?.HEAD
            ? ({
                  type: toGitRefType(dto.HEAD.type),
                  name: dto.HEAD.name,
                  commit: dto.HEAD.commit,
                  remote: dto.HEAD.remote,
                  upstream: dto.HEAD.upstream,
                  ahead: dto.HEAD.ahead,
                  behind: dto.HEAD.behind
              } satisfies GitBranch)
            : undefined,
        remotes: dto?.remotes ?? [],
        mergeChanges:
            dto?.mergeChanges?.map(
                (c) =>
                    ({
                        uri: URI.revive(c.uri),
                        originalUri: c.originalUri ? URI.revive(c.originalUri) : undefined,
                        modifiedUri: c.modifiedUri ? URI.revive(c.modifiedUri) : undefined
                    }) satisfies GitChange
            ) ?? [],
        indexChanges:
            dto?.indexChanges?.map(
                (c) =>
                    ({
                        uri: URI.revive(c.uri),
                        originalUri: c.originalUri ? URI.revive(c.originalUri) : undefined,
                        modifiedUri: c.modifiedUri ? URI.revive(c.modifiedUri) : undefined
                    }) satisfies GitChange
            ) ?? [],
        workingTreeChanges:
            dto?.workingTreeChanges?.map(
                (c) =>
                    ({
                        uri: URI.revive(c.uri),
                        originalUri: c.originalUri ? URI.revive(c.originalUri) : undefined,
                        modifiedUri: c.modifiedUri ? URI.revive(c.modifiedUri) : undefined
                    }) satisfies GitChange
            ) ?? [],
        untrackedChanges:
            dto?.untrackedChanges?.map(
                (c) =>
                    ({
                        uri: URI.revive(c.uri),
                        originalUri: c.originalUri ? URI.revive(c.originalUri) : undefined,
                        modifiedUri: c.modifiedUri ? URI.revive(c.modifiedUri) : undefined
                    }) satisfies GitChange
            ) ?? []
    };
}

@extHostNamedCustomer(MainContext.MainThreadGitExtension)
export class MainThreadGitExtensionService
    extends Disposable
    implements MainThreadGitExtensionShape, IGitExtensionDelegate
{
    private readonly _proxy: ExtHostGitExtensionShape;
    private readonly _openRepositorySequencer = new Sequencer();

    private _repositoryHandles = new ResourceMap<number>();
    private readonly _repositories = new Map<number, GitRepository>();

    get repositories(): Iterable<IGitRepository> {
        return this._repositories.values();
    }

    constructor(
        extHostContext: IExtHostContext,
        @IGitService private readonly gitService: IGitService
    ) {
        super();

        this._proxy = extHostContext.getProxy(ExtHostContext.ExtHostGitExtension);
        this._initializeDelegate()?.catch(onUnexpectedError);
    }

    private async _initializeDelegate(): Promise<void> {
        // Check whether the vscode.git extension is available in the extension host
        // process before setting the delegate. The delegate should only be set once,
        // for the extension host process that runs the vscode.git extension
        const isExtensionAvailable = await this._proxy.$isGitExtensionAvailable();

        if (isExtensionAvailable && !this._store.isDisposed) {
            this._register(this.gitService.setDelegate(this));
        }
    }

    async openRepository(uri: URI, token?: CancellationToken): Promise<IGitRepository | undefined> {
        return this._openRepositorySequencer.queue(async () => {
            if (token?.isCancellationRequested) {
                return undefined;
            }

            // Open the repository
            const result = await this._proxy.$openRepository(uri);
            if (!result) {
                return undefined;
            }

            const repositoryRootUri = URI.revive(result.rootUri);

            const state = toGitRepositoryState(result.state);
            let repository = this._repositories.get(result.handle);
            if (repository) {
                repository.updateState(state);
            } else {
                repository = new GitRepository(repositoryRootUri, state, this);
                this._repositories.set(result.handle, repository);
            }
            this._repositoryHandles.set(repositoryRootUri, result.handle);

            // Wait for the repository to be fully initialized before returning it
            await waitForState(repository.state, (state) => state.HEAD !== undefined);

            return repository;
        });
    }

    async getRefs(root: URI, query: GitRefQuery, token?: CancellationToken): Promise<GitRef[]> {
        const handle = this._repositoryHandles.get(root);
        if (handle === undefined) {
            return [];
        }

        const result = await this._proxy.$getRefs(handle, query, token);

        if (token?.isCancellationRequested) {
            return [];
        }

        return result.map((ref) => ({ ...ref, type: toGitRefType(ref.type) }) satisfies GitRef);
    }

    async commitFiles(root: URI, files: readonly URI[], message: string, options?: GitCommitOptions): Promise<void> {
        const handle = this._repositoryHandles.get(root);
        if (handle === undefined) {
            throw new Error(`Git repository is not open: ${root.toString()}`);
        }

        await this._proxy.$commitFiles(handle, [...files], message, options);
    }

    async $onDidChangeRepository(handle: number): Promise<void> {
        const repository = this._repositories.get(handle);
        if (!repository) {
            return;
        }

        const state = await this._proxy.$getRepositoryState(handle);
        if (!state) {
            return;
        }

        // Update the repository state
        repository.updateState(toGitRepositoryState(state));
    }
}

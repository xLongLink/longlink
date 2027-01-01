/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { RunOnceScheduler } from '@vswork/core/common/async.js';
import { Disposable, dispose, IDisposable } from '@vswork/core/common/lifecycle.js';
import { FileAccess } from '@vswork/core/common/network.js';
import { URI } from '@vswork/core/common/uri.js';
import { IWebWorkerClient } from '@vswork/core/common/worker/webWorker.js';
import { ILink } from '@vswork/editor/common/languages.js';
import { ILanguageFeaturesService } from '@vswork/editor/common/services/languageFeatures.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { WorkerTextModelSyncClient } from '@vswork/editor/common/services/textModelSync/textModelSync.impl.js';
import { WebWorkerDescriptor } from '@vswork/platform/webWorker/browser/webWorkerDescriptor.js';
import { IWebWorkerService } from '@vswork/platform/webWorker/browser/webWorkerService.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { LOG_MODE_ID, OUTPUT_MODE_ID } from '@/vs/workbench/services/output/common/output.js';
import { OutputLinkComputer } from '@/vs/workbench/contrib/output/common/outputLinkComputer.js';

export class OutputLinkProvider extends Disposable {
    private static readonly DISPOSE_WORKER_TIME = 3 * 60 * 1000; // dispose worker after 3 minutes of inactivity

    private worker?: OutputLinkWorkerClient;
    private disposeWorkerScheduler: RunOnceScheduler;
    private linkProviderRegistration: IDisposable | undefined;

    constructor(
        @IWorkspaceContextService
        private readonly contextService: IWorkspaceContextService,
        @IModelService private readonly modelService: IModelService,
        @ILanguageFeaturesService
        private readonly languageFeaturesService: ILanguageFeaturesService,
        @IWebWorkerService private readonly webWorkerService: IWebWorkerService
    ) {
        super();

        this.disposeWorkerScheduler = this._register(
            new RunOnceScheduler(() => this.disposeWorker(), OutputLinkProvider.DISPOSE_WORKER_TIME)
        );

        this.registerListeners();
        this.updateLinkProviderWorker();
    }

    private registerListeners(): void {
        this._register(this.contextService.onDidChangeWorkspaceFolders(() => this.updateLinkProviderWorker()));
    }

    private updateLinkProviderWorker(): void {
        // Setup link provider depending on folders being opened or not
        const folders = this.contextService.getWorkspace().folders;
        if (folders.length > 0) {
            if (!this.linkProviderRegistration) {
                this.linkProviderRegistration = this.languageFeaturesService.linkProvider.register(
                    [
                        { language: OUTPUT_MODE_ID, scheme: '*' },
                        { language: LOG_MODE_ID, scheme: '*' }
                    ],
                    {
                        provideLinks: async (model) => {
                            const links = await this.provideLinks(model.uri);

                            return links && { links };
                        }
                    }
                );
            }
        } else {
            dispose(this.linkProviderRegistration);
            this.linkProviderRegistration = undefined;
        }

        // Dispose worker to recreate with folders on next provideLinks request
        this.disposeWorker();
        this.disposeWorkerScheduler.cancel();
    }

    private getOrCreateWorker(): OutputLinkWorkerClient {
        this.disposeWorkerScheduler.schedule();

        if (!this.worker) {
            this.worker = new OutputLinkWorkerClient(this.contextService, this.modelService, this.webWorkerService);
        }

        return this.worker;
    }

    private async provideLinks(modelUri: URI): Promise<ILink[]> {
        return this.getOrCreateWorker().provideLinks(modelUri);
    }

    private disposeWorker(): void {
        if (this.worker) {
            this.worker.dispose();
            this.worker = undefined;
        }
    }
}

class OutputLinkWorkerClient extends Disposable {
    private readonly _workerClient: IWebWorkerClient<OutputLinkComputer>;
    private readonly _workerTextModelSyncClient: WorkerTextModelSyncClient;
    private readonly _initializeBarrier: Promise<void>;

    constructor(
        @IWorkspaceContextService
        private readonly contextService: IWorkspaceContextService,
        @IModelService modelService: IModelService,
        @IWebWorkerService webWorkerService: IWebWorkerService
    ) {
        super();
        this._workerClient = this._register(
            webWorkerService.createWorkerClient<OutputLinkComputer>(
                new WebWorkerDescriptor({
                    esmModuleLocation: FileAccess.asBrowserUri(
                        'vs/workbench/contrib/output/common/outputLinkComputerMain.js'
                    ),
                    label: 'OutputLinkDetectionWorker'
                })
            )
        );
        this._workerTextModelSyncClient = this._register(
            WorkerTextModelSyncClient.create(this._workerClient, modelService)
        );
        this._initializeBarrier = this._ensureWorkspaceFolders();
    }

    private async _ensureWorkspaceFolders(): Promise<void> {
        await this._workerClient.proxy.$setWorkspaceFolders(
            this.contextService.getWorkspace().folders.map((folder) => folder.uri.toString())
        );
    }

    public async provideLinks(modelUri: URI): Promise<ILink[]> {
        await this._initializeBarrier;
        this._workerTextModelSyncClient.ensureSyncedResources([modelUri]);
        return this._workerClient.proxy.$computeLinks(modelUri.toString());
    }
}

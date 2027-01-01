/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Barrier } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter } from '@vswork/core/common/event.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import * as perf from '@vswork/core/common/performance.js';
import { ExtensionIdentifier } from '@vswork/platform/extensions/common/extensions.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';

import { ILifecycleService, LifecyclePhase } from '@/vs/workbench/services/lifecycle/common/lifecycle.js';
import { ActivationKind, IExtensionService, NullExtensionService } from '@/vs/workbench/services/extensions/common/extensions.js';
import { FetchFileSystemProvider } from '@/vs/workbench/services/extensions/browser/webWorkerFileSystemProvider.js';

export class ExtensionService extends NullExtensionService {
    private readonly store = new DisposableStore();
    private readonly ready = new Barrier();
    private readonly registered = this.store.add(new Emitter<void>());
    private readonly statusChanged = this.store.add(new Emitter<ExtensionIdentifier[]>());
    override readonly onDidRegisterExtensions = this.registered.event;
    override readonly onDidChangeExtensionsStatus = this.statusChanged.event;

    constructor(@IFileService files: IFileService, @ILifecycleService lifecycle: ILifecycleService) {
        super();
        const provider = new FetchFileSystemProvider();
        this.store.add(files.registerProvider(Schemas.http, provider));
        this.store.add(files.registerProvider(Schemas.https, provider));
        lifecycle
            .when(LifecyclePhase.Ready)
            .then(() => this.register())
            .catch(onUnexpectedError);
    }

    private register(): void {
        if (this.ready.isOpen() || this.store.isDisposed) return;
        perf.mark('code/willLoadExtensions');
        this.ready.open();
        this.registered.fire();
        this.statusChanged.fire([]);
        perf.mark('code/didLoadExtensions');
    }

    override whenInstalledExtensionsRegistered(): Promise<boolean> {
        return this.ready.wait();
    }

    override activationEventIsDone(_event: string): boolean {
        return this.ready.isOpen();
    }

    override async activateByEvent(_event: string, kind = ActivationKind.Normal): Promise<void> {
        if (kind === ActivationKind.Immediate) this.register();
        await this.ready.wait();
    }

    dispose(): void {
        if (!this.ready.isOpen()) this.ready.open();
        this.store.dispose();
    }
}

registerSingleton(IExtensionService, ExtensionService, InstantiationType.Eager);

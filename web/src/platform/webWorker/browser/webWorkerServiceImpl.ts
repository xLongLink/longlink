/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createTrustedTypesPolicy } from '@/base/browser/trustedTypes.js';
import { toError } from '@/base/common/errors.js';
import { Emitter } from '@/base/common/event.js';
import { Disposable, IDisposable, toDisposable } from '@/base/common/lifecycle.js';
import { COI } from '@/base/common/network.js';
import { IWebWorker, IWebWorkerClient, Message, WebWorkerClient } from '@/base/common/worker/webWorker.js';
import { getNLSLanguage, getNLSMessages } from '@/nls.js';

import { IWebWorkerService, WebWorkerDescriptor } from '@/platform/webWorker/browser/webWorkerService.js';

export class WebWorkerService implements IWebWorkerService {
    private static _workerIdPool: number = 0;
    declare readonly _serviceBrand: undefined;

    createWorkerClient<T extends object>(descriptor: WebWorkerDescriptor): IWebWorkerClient<T> {
        const id = ++WebWorkerService._workerIdPool;
        const workerUrlWithNls = getWorkerBootstrapUrl(descriptor.label, this.getWorkerUrl(descriptor));
        const revoke = toDisposable(() => URL.revokeObjectURL(workerUrlWithNls));
        try {
            const worker = createBlobWorker(workerUrlWithNls, { name: descriptor.label, type: 'module' });
            return new WebWorkerClient<T>(new WebWorker(worker, id, revoke));
        } catch (error) {
            revoke.dispose();
            throw error;
        }
    }

    getWorkerUrl({ esmModuleLocation }: WebWorkerDescriptor): string {
        const uri = typeof esmModuleLocation === 'function' ? esmModuleLocation() : esmModuleLocation;
        return uri.toString(true);
    }
}

type WorkerPolicy = Pick<TrustedTypePolicy, 'createScriptURL'>;

const ttPolicy = ((): WorkerPolicy | undefined => {
    type WorkerGlobalWithPolicy = typeof globalThis & { workerttPolicy?: WorkerPolicy };

    // Reuse the trusted types policy defined from worker bootstrap
    // when available.
    // Refs https://github.com/microsoft/vscode/issues/222193
    const workerGlobalThis = globalThis as WorkerGlobalWithPolicy;
    if (
        typeof self === 'object' &&
        self.constructor &&
        self.constructor.name === 'DedicatedWorkerGlobalScope' &&
        workerGlobalThis.workerttPolicy !== undefined
    ) {
        return workerGlobalThis.workerttPolicy;
    } else {
        return createTrustedTypesPolicy('defaultWorkerFactory', { createScriptURL: (value: string) => value });
    }
})();

export function createBlobWorker(blobUrl: string, options?: WorkerOptions): Worker {
    if (!blobUrl.startsWith('blob:')) {
        throw new URIError('Not a blob-url: ' + blobUrl);
    }
    const BlobWorker = Worker as new (url: string | TrustedScriptURL, options: WorkerOptions) => Worker;
    return new BlobWorker(ttPolicy ? ttPolicy.createScriptURL(blobUrl) : blobUrl, { ...options, type: 'module' });
}

function getWorkerBootstrapUrl(label: string, workerScriptUrl: string): string {
    if (
        /^((http:)|(https:)|(file:))/.test(workerScriptUrl) &&
        workerScriptUrl.substring(0, globalThis.origin.length) !== globalThis.origin
    ) {
        // this is the cross-origin case
        // i.e. the webpage is running at a different origin than where the scripts are loaded from
    } else {
        const start = workerScriptUrl.lastIndexOf('?');
        const end = workerScriptUrl.lastIndexOf('#', start);
        const params =
            start > 0
                ? new URLSearchParams(workerScriptUrl.substring(start + 1, ~end ? end : undefined))
                : new URLSearchParams();

        COI.addSearchParam(params, true, true);
        const search = params.toString();
        if (!search) {
            workerScriptUrl = `${workerScriptUrl}#${label}`;
        } else {
            workerScriptUrl = `${workerScriptUrl}?${params.toString()}#${label}`;
        }
    }

    // In below blob code, we are using JSON.stringify to ensure the passed
    // in values are not breaking our script. The values may contain string
    // terminating characters (such as ' or ").
    const blob = new Blob(
        [
            `/*${label}*/`,
            `globalThis._VSCODE_NLS_MESSAGES = ${JSON.stringify(getNLSMessages())};`,
            `globalThis._VSCODE_NLS_LANGUAGE = ${JSON.stringify(getNLSLanguage())};`,
            `globalThis._VSCODE_FILE_ROOT = ${JSON.stringify(globalThis._VSCODE_FILE_ROOT)};`,
            `try {`,
            `const ttPolicy = globalThis.trustedTypes?.createPolicy('defaultWorkerFactory', { createScriptURL: value => value });`,
            `globalThis.workerttPolicy = ttPolicy;`,
            `await import(ttPolicy?.createScriptURL(${JSON.stringify(workerScriptUrl)}) ?? ${JSON.stringify(workerScriptUrl)});`,
            `globalThis.postMessage({ type: 'vscode-worker-ready' });`,
            `} catch (error) { globalThis.postMessage({ type: 'vscode-worker-error', message: String(error) }); }`,
            `/*${label}*/`
        ],
        { type: 'application/javascript' }
    );
    return URL.createObjectURL(blob);
}

class WebWorker extends Disposable implements IWebWorker {
    private pending: [unknown, Transferable[]][] | undefined = [];

    private readonly _onMessage = this._register(new Emitter<Message>());
    public readonly onMessage = this._onMessage.event;

    private readonly _onError = this._register(new Emitter<Error>());
    public readonly onError = this._onError.event;

    constructor(
        private readonly worker: Worker,
        private readonly id: number,
        revoke: IDisposable
    ) {
        super();
        this._register(revoke);
        worker.onmessage = ({ data }: MessageEvent<unknown>) => {
            if (!data || typeof data !== 'object' || !('type' in data)) {
                return;
            }
            if (data.type === 'vscode-worker-error' && 'message' in data && typeof data.message === 'string') {
                this._onError.fire(new Error(data.message));
            } else if (data.type === 'vscode-worker-ready' && this.pending) {
                revoke.dispose();
                worker.onmessage = (ev: MessageEvent<Message>) => this._onMessage.fire(ev.data);
                const pending = this.pending;
                this.pending = undefined;
                for (const [message, transfer] of pending) {
                    this.postMessage(message, transfer);
                }
            }
        };
        worker.onerror = (ev) => this._onError.fire(new Error(ev.message || 'Worker failed', { cause: ev.error }));
        worker.onmessageerror = () => this._onError.fire(new Error('Failed to deserialize worker message'));
        this.postMessage('-please-ignore-', []);
        this._register(
            toDisposable(() => {
                this.pending = undefined;
                worker.onmessage = null;
                worker.onmessageerror = null;
                worker.onerror = null;
                worker.terminate();
            })
        );
    }

    public getId(): number {
        return this.id;
    }

    public postMessage(message: unknown, transfer: Transferable[]): void {
        if (this._store.isDisposed) {
            return;
        }
        if (this.pending) {
            this.pending.push([message, transfer]);
            return;
        }
        try {
            this.worker.postMessage(message, transfer);
        } catch (err) {
            this._onError.fire(toError(err));
        }
    }
}

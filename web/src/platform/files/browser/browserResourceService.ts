/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationError } from '@/base/common/errors.js';
import { Disposable, DisposableMap, IDisposable, IReference, toDisposable } from '@/base/common/lifecycle.js';
import { ResourceMap } from '@/base/common/map.js';
import { getMediaOrTextMime } from '@/base/common/mime.js';
import { FileAccess } from '@/base/common/network.js';
import { URI } from '@/base/common/uri.js';

import { IBrowserResourceService } from '@/platform/files/common/browserResourceService.js';
import { IFileService } from '@/platform/files/common/files.js';
export { IBrowserResourceService } from '@/platform/files/common/browserResourceService.js';

interface IObjectUrlEntry {
    readonly value: Promise<URI>;
    references: number;
}

function revokeObjectUrl(entry: IObjectUrlEntry): void {
    void entry.value.then(
        (uri) => URL.revokeObjectURL(uri.toString(true)),
        () => {
            /* No URL was created. */
        }
    );
}

export class BrowserResourceService extends Disposable implements IBrowserResourceService {
    declare readonly _serviceBrand: undefined;

    private readonly registrations = this._register(new DisposableMap<string>());
    private readonly objectUrls = new ResourceMap<IObjectUrlEntry>();

    constructor(@IFileService private readonly fileService: IFileService) {
        super();
        this._register(
            toDisposable(() => {
                for (const entry of this.objectUrls.values()) {
                    revokeObjectUrl(entry);
                }
                this.objectUrls.clear();
            })
        );
    }

    registerScheme(scheme: string): IDisposable {
        if (this.registrations.has(scheme)) {
            throw new Error(`Browser resource scheme already registered: ${scheme}`);
        }
        const registration = FileAccess.registerBrowserUriProvider(scheme, {
            resolve: (resource) => this.acquireObjectUrl(resource)
        });
        this.registrations.set(scheme, registration);
        return toDisposable(() => this.registrations.deleteAndDispose(scheme));
    }

    resolve(resource: URI): Promise<IReference<URI>> | undefined {
        return this.registrations.has(resource.scheme) ? this.acquireObjectUrl(resource) : undefined;
    }

    private async acquireObjectUrl(resource: URI): Promise<IReference<URI>> {
        let entry = this.objectUrls.get(resource);
        if (!entry) {
            entry = { value: this.createObjectUrl(resource), references: 0 };
            this.objectUrls.set(resource, entry);
        }
        entry.references++;
        const current = entry;
        const release = toDisposable(() => {
            current.references--;
            // A synchronous rerender can acquire the same resource before its previous URL is released.
            queueMicrotask(() => {
                if (current.references === 0 && this.objectUrls.get(resource) === current) {
                    this.objectUrls.delete(resource);
                    revokeObjectUrl(current);
                }
            });
        });
        try {
            return { object: await current.value, dispose: () => release.dispose() };
        } catch (error) {
            release.dispose();
            throw error;
        }
    }

    private async createObjectUrl(resource: URI): Promise<URI> {
        const content = await this.fileService.readFile(resource);
        if (this._store.isDisposed) {
            throw new CancellationError();
        }
        return URI.parse(
            URL.createObjectURL(
                new Blob([content.value.buffer as Uint8Array<ArrayBuffer>], { type: getMediaOrTextMime(resource.path) })
            )
        );
    }
}

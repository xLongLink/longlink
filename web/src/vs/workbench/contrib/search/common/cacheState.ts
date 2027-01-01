/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { defaultGenerator } from '@vswork/core/common/idGenerator.js';
import { equals } from '@vswork/core/common/objects.js';

import { IFileQuery } from '@/vs/workbench/services/search/common/search.js';

enum LoadingPhase {
    Created = 1,
    Loading = 2,
    Loaded = 3,
    Errored = 4,
    Disposed = 5
}

export class FileQueryCacheState {
    private readonly _cacheKey;
    get cacheKey(): string {
        if (this.loadingPhase === LoadingPhase.Loaded || !this.previousCacheState) {
            return this._cacheKey;
        }

        return this.previousCacheState.cacheKey;
    }

    get isLoaded(): boolean {
        const isLoaded = this.loadingPhase === LoadingPhase.Loaded;

        return isLoaded || !this.previousCacheState ? isLoaded : this.previousCacheState.isLoaded;
    }

    get isUpdating(): boolean {
        const isUpdating = this.loadingPhase === LoadingPhase.Loading;

        return isUpdating || !this.previousCacheState ? isUpdating : this.previousCacheState.isUpdating;
    }

    private readonly query;

    private loadingPhase;
    private loadPromise: Promise<void> | undefined;

    constructor(
        private cacheQuery: (cacheKey: string) => IFileQuery,
        private loadFn: (query: IFileQuery) => Promise<unknown>,
        private disposeFn: (cacheKey: string) => Promise<void>,
        private previousCacheState: FileQueryCacheState | undefined
    ) {
        this._cacheKey = defaultGenerator.nextId();
        this.query = this.cacheQuery(this._cacheKey);
        this.loadingPhase = LoadingPhase.Created;
        if (this.previousCacheState) {
            const current = Object.assign({}, this.query, { cacheKey: null });
            const previous = Object.assign({}, this.previousCacheState.query, { cacheKey: null });
            if (!equals(current, previous)) {
                this.previousCacheState.dispose();
                this.previousCacheState = undefined;
            }
        }
    }

    load(): FileQueryCacheState {
        if (this.isUpdating) {
            return this;
        }

        this.loadingPhase = LoadingPhase.Loading;

        this.loadPromise = (async () => {
            try {
                await this.loadFn(this.query);

                this.loadingPhase = LoadingPhase.Loaded;

                if (this.previousCacheState) {
                    this.previousCacheState.dispose();
                    this.previousCacheState = undefined;
                }
            } catch (error) {
                this.loadingPhase = LoadingPhase.Errored;

                throw error;
            }
        })();

        return this;
    }

    dispose(): void {
        if (this.loadPromise) {
            (async () => {
                try {
                    await this.loadPromise;
                } catch {
                    // ignore
                }

                this.loadingPhase = LoadingPhase.Disposed;
                this.disposeFn(this._cacheKey)?.catch(onUnexpectedError);
            })().catch(onUnexpectedError);
        } else {
            this.loadingPhase = LoadingPhase.Disposed;
        }

        if (this.previousCacheState) {
            this.previousCacheState.dispose();
            this.previousCacheState = undefined;
        }
    }
}

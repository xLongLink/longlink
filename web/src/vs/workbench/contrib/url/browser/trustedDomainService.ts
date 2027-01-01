/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { WindowIdleValue } from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope } from '@vswork/platform/storage/common/storage.js';
import { isURLDomainTrusted } from '@vswork/platform/url/common/trustedDomains.js';

import { ITrustedDomainService } from '@/vs/workbench/contrib/url/common/trustedDomainService.js';
import { readStaticTrustedDomains, TRUSTED_DOMAINS_STORAGE_KEY } from '@/vs/workbench/contrib/url/browser/trustedDomains.js';

export { ITrustedDomainService };

export class TrustedDomainService extends Disposable implements ITrustedDomainService {
    _serviceBrand: undefined;

    private _staticTrustedDomainsResult!: WindowIdleValue<string[]>;

    private _onDidChangeTrustedDomains: Emitter<void> = this._register(new Emitter<void>());
    readonly onDidChangeTrustedDomains: Event<void> = this._onDidChangeTrustedDomains.event;

    constructor(
        @IInstantiationService
        private readonly _instantiationService: IInstantiationService,
        @IStorageService private readonly _storageService: IStorageService
    ) {
        super();

        const initStaticDomainsResult = () => {
            return new WindowIdleValue(mainWindow, () => {
                const { defaultTrustedDomains, trustedDomains } =
                    this._instantiationService.invokeFunction(readStaticTrustedDomains);
                return [...defaultTrustedDomains, ...trustedDomains];
            });
        };
        this._staticTrustedDomainsResult = initStaticDomainsResult();
        this._register(
            this._storageService.onDidChangeValue(
                StorageScope.APPLICATION,
                TRUSTED_DOMAINS_STORAGE_KEY,
                this._store
            )(() => {
                this._staticTrustedDomainsResult?.dispose();
                this._staticTrustedDomainsResult = initStaticDomainsResult();
                this._onDidChangeTrustedDomains.fire();
            })
        );
    }

    get trustedDomains(): string[] {
        return this._staticTrustedDomainsResult.value;
    }

    isValid(resource: URI): boolean {
        const { defaultTrustedDomains, trustedDomains } =
            this._instantiationService.invokeFunction(readStaticTrustedDomains);
        const allTrustedDomains = [...defaultTrustedDomains, ...trustedDomains];

        return isURLDomainTrusted(resource, allTrustedDomains);
    }
}

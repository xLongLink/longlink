/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@vswork/core/common/event.js';
import { URI } from '@vswork/core/common/uri.js';
import { isURLDomainTrusted } from '@vswork/platform/url/common/trustedDomains.js';

import { ITrustedDomainService } from '../../../../../../src/vs/workbench/contrib/url/common/trustedDomainService.js';

export class MockTrustedDomainService implements ITrustedDomainService {
    _serviceBrand: undefined;

    constructor(private readonly _trustedDomains: string[] = []) {}

    readonly onDidChangeTrustedDomains: Event<void> = Event.None;

    get trustedDomains(): string[] {
        return this._trustedDomains;
    }

    isValid(resource: URI): boolean {
        return isURLDomainTrusted(resource, this._trustedDomains);
    }
}

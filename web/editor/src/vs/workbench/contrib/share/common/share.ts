/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { Selection } from '@vswork/editor/common/core/selection.js';
import { LanguageSelector } from '@vswork/editor/common/languageSelector.js';
import { ISubmenuItem } from '@vswork/platform/actions/common/actions.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';

export interface IShareableItem {
    resourceUri: URI;
    selection?: Selection;
}

export interface IShareProvider {
    readonly id: string;
    readonly label: string;
    readonly priority: number;
    readonly selector: LanguageSelector;
    prepareShare?(item: IShareableItem, token: CancellationToken): PromiseLike<boolean | undefined>;
    provideShare(item: IShareableItem, token: CancellationToken): PromiseLike<URI | string | undefined>;
}

export const IShareService = createDecorator<IShareService>('shareService');
export interface IShareService {
    _serviceBrand: undefined;

    registerShareProvider(provider: IShareProvider): IDisposable;
    getShareActions(): ISubmenuItem[];
    provideShare(item: IShareableItem, token: CancellationToken): PromiseLike<URI | string | undefined>;
}

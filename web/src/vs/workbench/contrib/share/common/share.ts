/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@/vs/base/common/cancellation.js';
import { IDisposable } from '@/vs/base/common/lifecycle.js';
import { URI } from '@/vs/base/common/uri.js';
import { Selection } from '@/vs/editor/common/core/selection.js';
import { LanguageSelector } from '@/vs/editor/common/languageSelector.js';
import { ISubmenuItem } from '@/vs/platform/actions/common/actions.js';
import { createDecorator } from '@/vs/platform/instantiation/common/instantiation.js';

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

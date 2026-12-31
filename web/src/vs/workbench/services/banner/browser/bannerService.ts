/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { MarkdownString } from '@vswork/core/common/htmlContent.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { URI } from '@vswork/core/common/uri.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILinkDescriptor } from '@vswork/platform/opener/browser/link.js';

export interface IBannerItem {
    readonly id: string;
    readonly icon: ThemeIcon | URI | undefined;
    readonly message: string | MarkdownString;
    readonly actions?: ReadonlyArray<ILinkDescriptor>;
    readonly ariaLabel?: string;
    readonly onClose?: () => void;
    readonly closeLabel?: string;
    /** Higher-priority banners are shown first. Equal priorities use the most recently shown item. */
    readonly priority?: number;
    readonly neutral?: boolean;
}

export const IBannerService = createDecorator<IBannerService>('bannerService');

export interface IBannerService {
    readonly _serviceBrand: undefined;

    focus(): void;
    focusNextAction(): void;
    focusPreviousAction(): void;
    hide(id: string): void;
    show(item: IBannerItem): void;
}

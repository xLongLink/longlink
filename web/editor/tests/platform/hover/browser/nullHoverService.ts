/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { IManagedHoverContent, IManagedHoverOptions } from '@vswork/core/browser/ui/hover/hover.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';

import type { IHoverService } from '../../../../src/vs/platform/hover/browser/hover.js';

export const NullHoverService: IHoverService = {
    _serviceBrand: undefined,
    getStickyHover: () => undefined,
    hideHover: () => undefined,
    showInstantHover: () => undefined,
    showDelayedHover: () => undefined,
    setupDelayedHover: () => Disposable.None,
    setupDelayedHoverAtMouse: () => Disposable.None,
    setupManagedHover: () => ({
        dispose: () => {},
        show: (_focus?: boolean) => {},
        hide: () => {},
        update: (_tooltip: IManagedHoverContent, _options?: IManagedHoverOptions) => {}
    }),
    showAndFocusLastHover: () => undefined,
    showManagedHover: () => undefined
};

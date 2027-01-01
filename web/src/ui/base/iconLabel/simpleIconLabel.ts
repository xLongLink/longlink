/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';
import { reset } from '@vswork/core/browser/dom.js';
import type { IManagedHover } from '@/ui/base/hover/hover.js';
import { getBaseLayerHoverDelegate } from '@/ui/base/hover/hoverDelegate2.js';
import { getDefaultHoverDelegate } from '@/ui/base/hover/hoverDelegateFactory.js';
import { renderLabelWithIcons } from '@/ui/base/iconLabel/iconLabels.js';

export class SimpleIconLabel implements IDisposable {
    private hover?: IManagedHover;

    constructor(private readonly _container: HTMLElement) {}

    set text(text: string) {
        reset(this._container, ...renderLabelWithIcons(text ?? ''));
    }

    set title(title: string) {
        if (!this.hover && title) {
            this.hover = getBaseLayerHoverDelegate().setupManagedHover(
                getDefaultHoverDelegate('mouse'),
                this._container,
                title
            );
        } else if (this.hover) {
            Promise.resolve(this.hover.update(title)).catch(onUnexpectedError);
        }
    }

    dispose(): void {
        this.hover?.dispose();
    }
}

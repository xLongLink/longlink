/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import '@/vs/editor/contrib/colorPicker/browser/colorPicker.css';
import * as dom from '@vswork/core/browser/dom.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Emitter } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { localize } from '@vswork/core/nls.js';
import { registerIcon } from '@vswork/platform/theme/common/iconRegistry.js';

const $ = dom.$;

export class CloseButton extends Disposable {
    private _button: HTMLElement;
    private readonly _onClicked = this._register(new Emitter<void>());
    public readonly onClicked = this._onClicked.event;

    constructor(container: HTMLElement) {
        super();
        this._button = document.createElement('div');
        this._button.classList.add('close-button');
        dom.append(container, this._button);

        const innerDiv = document.createElement('div');
        innerDiv.classList.add('close-button-inner-div');
        dom.append(this._button, innerDiv);

        const closeButton = dom.append(
            innerDiv,
            $(
                '.button' +
                    ThemeIcon.asCSSSelector(
                        registerIcon(
                            'color-picker-close',
                            Codicon.close,
                            localize('closeIcon', 'Icon to close the color picker')
                        )
                    )
            )
        );
        closeButton.classList.add('close-icon');
        this._register(
            dom.addDisposableListener(this._button, dom.EventType.CLICK, () => {
                this._onClicked.fire();
            })
        );
    }
}

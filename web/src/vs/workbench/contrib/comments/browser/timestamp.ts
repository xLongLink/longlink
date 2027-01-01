/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '@vswork/core/browser/dom.js';
import type { IManagedHover } from '@vswork/ui/base/hover/hover.js';
import { getDefaultHoverDelegate } from '@vswork/ui/base/hover/hoverDelegateFactory.js';
import { fromNow } from '@vswork/core/common/date.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { language } from '@vswork/core/common/platform.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import type { IHoverService } from '@vswork/platform/hover/browser/hover.js';

import { COMMENTS_SECTION, ICommentsConfiguration } from '@/vs/workbench/contrib/comments/common/commentsConfiguration.js';

export class TimestampWidget extends Disposable {
    private _date: HTMLElement;
    private _timestamp: Date | undefined;
    private _useRelativeTime: boolean;

    private hover: IManagedHover;

    constructor(
        private configurationService: IConfigurationService,
        hoverService: IHoverService,
        container: HTMLElement,
        timeStamp?: Date
    ) {
        super();
        this._date = dom.append(container, dom.$('span.timestamp'));
        this._date.style.display = 'none';
        this._useRelativeTime = this.useRelativeTimeSetting;
        this.hover = this._register(hoverService.setupManagedHover(getDefaultHoverDelegate('mouse'), this._date, ''));
        this.setTimestamp(timeStamp)?.catch(onUnexpectedError);
    }

    private get useRelativeTimeSetting(): boolean {
        return this.configurationService.getValue<ICommentsConfiguration>(COMMENTS_SECTION).useRelativeTime;
    }

    public setTimestamp(timestamp: Date | undefined) {
        if (timestamp !== this._timestamp || this.useRelativeTimeSetting !== this._useRelativeTime) {
            this.updateDate(timestamp);
        }
        this._timestamp = timestamp;
        this._useRelativeTime = this.useRelativeTimeSetting;
        return Promise.resolve();
    }

    private updateDate(timestamp?: Date) {
        if (!timestamp) {
            this._date.textContent = '';
            this._date.style.display = 'none';
        } else if (timestamp !== this._timestamp || this.useRelativeTimeSetting !== this._useRelativeTime) {
            this._date.style.display = '';
            let textContent: string;
            let tooltip: string | undefined;
            if (this.useRelativeTimeSetting) {
                textContent = this.getRelative(timestamp);
                tooltip = this.getDateString(timestamp);
            } else {
                textContent = this.getDateString(timestamp);
            }

            this._date.textContent = textContent;
            Promise.resolve(this.hover.update(tooltip ?? '')).catch(onUnexpectedError);
        }
    }

    private getRelative(date: Date): string {
        return fromNow(date, true, true);
    }

    private getDateString(date: Date): string {
        return date.toLocaleString(language);
    }
}

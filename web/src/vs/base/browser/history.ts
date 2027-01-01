/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@/vs/base/common/event.js';

export interface IHistoryNavigationWidget {
    readonly element: HTMLElement;

    showPreviousValue(): void | Promise<void>;

    showNextValue(): void | Promise<void>;

    readonly onDidFocus: Event<void>;

    readonly onDidBlur: Event<void>;
}

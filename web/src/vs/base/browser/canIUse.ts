/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as browser from '@/vs/base/browser/browser.js';
import { mainWindow } from '@/vs/base/browser/window.js';

export const enum KeyboardSupport {
    Always,
    FullScreen,
    None
}

/**
 * Browser feature we can support in current platform, browser and environment.
 */
export const BrowserFeatures = {
    clipboard: {
        writeText:
            (document.queryCommandSupported && document.queryCommandSupported('copy')) ||
            !!(navigator && navigator.clipboard && navigator.clipboard.writeText),
        readText: !!(navigator && navigator.clipboard && navigator.clipboard.readText)
    },
    keyboard: (() => {
        if (browser.isStandalone()) {
            return KeyboardSupport.Always;
        }

        if ((navigator as Navigator & { keyboard?: unknown }).keyboard || browser.isSafari) {
            return KeyboardSupport.FullScreen;
        }

        return KeyboardSupport.None;
    })(),

    // 'ontouchstart' in window always evaluates to true with typescript's modern typings. This causes `window` to be
    // `never` later in `window.navigator`. That's why we need the explicit `window as Window` cast
    touch: 'ontouchstart' in mainWindow || navigator.maxTouchPoints > 0,
    pointerEvents: mainWindow.PointerEvent && ('ontouchstart' in mainWindow || navigator.maxTouchPoints > 0)
};

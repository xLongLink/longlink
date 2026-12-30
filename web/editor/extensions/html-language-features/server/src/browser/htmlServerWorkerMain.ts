/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';

let initialized = false;
const pendingMessages: MessageEvent<unknown>[] = [];
const messageHandler = async (e: MessageEvent<unknown>) => {
    if (!initialized) {
        const l10nLog: string[] = [];
        initialized = true;
        const i10lLocation = e.data && typeof e.data === 'object' && 'i10lLocation' in e.data && e.data.i10lLocation;
        if (typeof i10lLocation === 'string' && i10lLocation) {
            try {
                await l10n.config({ uri: i10lLocation });
                l10nLog.push(`l10n: Configured to ${i10lLocation}.`);
            } catch (e) {
                l10nLog.push(`l10n: Problems loading ${i10lLocation} : ${e}.`);
            }
        } else {
            l10nLog.push(`l10n: No bundle configured.`);
        }
        await import('./htmlServerMain.js');
        if (self.onmessage !== messageHandler) {
            pendingMessages.forEach((msg) => {
                self.onmessage?.(msg);
            });
            pendingMessages.length = 0;
        }
        l10nLog.forEach(console.log);
    } else {
        pendingMessages.push(e);
    }
};
self.onmessage = messageHandler;

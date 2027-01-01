/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@/vs/base/common/codicons.js';
import { safeIntl } from '@/vs/base/common/date.js';
import { language } from '@/vs/base/common/platform.js';
import { localize } from '@/vs/nls.js';
import { registerIcon } from '@/vs/platform/theme/common/iconRegistry.js';

interface ILocalHistoryDateFormatter {
    format: (timestamp: number) => string;
}

let localHistoryDateFormatter: ILocalHistoryDateFormatter | undefined = undefined;

export function getLocalHistoryDateFormatter(): ILocalHistoryDateFormatter {
    if (!localHistoryDateFormatter) {
        const options: Intl.DateTimeFormatOptions = {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
            hour: 'numeric',
            minute: 'numeric'
        };
        const formatter = safeIntl.DateTimeFormat(language, options).value;
        localHistoryDateFormatter = { format: (date) => formatter.format(date) };
    }

    return localHistoryDateFormatter;
}

export const LOCAL_HISTORY_ICON_RESTORE = registerIcon(
    'localHistory-restore',
    Codicon.check,
    localize('localHistoryRestore', 'Icon for restoring contents of a local history entry.')
);

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '@vswork/core/nls.js';
import { registerColor } from '@vswork/platform/theme/common/colorRegistry.js';

export const runIconForeground = registerColor(
    'debugIcon.startForeground',
    { dark: '#89D185', light: '#388A34', hcDark: '#89D185', hcLight: '#388A34' },
    localize('debugIcon.startForeground', 'Foreground color for run icons.')
);

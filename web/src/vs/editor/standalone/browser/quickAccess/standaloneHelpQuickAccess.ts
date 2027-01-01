/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { HelpQuickAccessProvider } from '@vswork/platform/quickinput/browser/helpQuickAccess.js';
import { Extensions, IQuickAccessRegistry } from '@vswork/platform/quickinput/common/quickAccess.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { QuickHelpNLS } from '@/vs/editor/common/standaloneStrings.js';

Registry.as<IQuickAccessRegistry>(Extensions.Quickaccess).registerQuickAccessProvider({
    ctor: HelpQuickAccessProvider,
    prefix: '',
    helpEntries: [{ description: QuickHelpNLS.helpQuickAccessActionLabel }]
});

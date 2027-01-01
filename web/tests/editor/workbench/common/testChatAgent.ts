/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDefaultChatAgent } from '@/vs/base/common/product.js';
import { upcastPartial } from '@web/tests/editor/core/common/mock.js';

export const testChatAgent = upcastPartial<IDefaultChatAgent>({
    extensionId: 'GitHub.copilot',
    chatExtensionId: 'GitHub.copilot-chat',
    completionsEnablementSetting: 'github.copilot.enable',
    nextEditSuggestionsSetting: 'github.copilot.nextEditSuggestions.enabled',
    provider: upcastPartial<IDefaultChatAgent['provider']>({
        default: { id: 'github', name: 'GitHub' },
        enterprise: { id: 'github-enterprise', name: 'GitHub Enterprise' }
    }),
    providerScopes: [['user:email']]
});

/* SPDX-License-Identifier: MIT */

import { localize } from '@vswork/core/nls.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';

interface PickRemoteSourceOptions {
    title?: string;
    placeholder?: string;
    urlLabel?: string;
}

// The browser workspace has no extension-host remote providers. Direct URLs
// retain the git-base command's string result, including when branch is set.
CommandsRegistry.registerCommand('git-base.api.getRemoteSources', async (accessor, options?: PickRemoteSourceOptions) => {
    if (!options) return;
    const url = await accessor.get(IQuickInputService).input({
        title: options.title,
        prompt: options.urlLabel,
        placeHolder: options.placeholder ?? localize('repositoryUrl', 'Provide repository URL')
    });
    return url?.trim() || undefined;
});

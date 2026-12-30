/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isString } from '@vswork/core/common/types.js';
import { URI, UriComponents } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { CommandsRegistry, ICommandService } from '@vswork/platform/commands/common/commands.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IOpenWindowOptions, IWindowOpenable } from '@vswork/platform/window/common/window.js';

CommandsRegistry.registerCommand(
    '_remoteCLI.openExternal',
    function (accessor: ServicesAccessor, uri: UriComponents | string): Promise<boolean> {
        const openerService = accessor.get(IOpenerService);
        return openerService.open(isString(uri) ? uri : URI.revive(uri), { openExternal: true, allowTunneling: true });
    }
);

CommandsRegistry.registerCommand(
    '_remoteCLI.windowOpen',
    function (accessor: ServicesAccessor, toOpen: IWindowOpenable[], options: IOpenWindowOptions) {
        const commandService = accessor.get(ICommandService);
        if (!toOpen.length) {
            return commandService.executeCommand('_files.newWindow', options);
        }
        return commandService.executeCommand('_files.windowOpen', toOpen, options);
    }
);

CommandsRegistry.registerCommand('_remoteCLI.getSystemStatus', () =>
    localize('statusUnsupported', 'The --status argument is not yet supported in browsers.')
);

CommandsRegistry.registerCommand('_remoteCLI.setClipboard', function (accessor: ServicesAccessor, content: string) {
    return accessor.get(IClipboardService).writeText(content);
});

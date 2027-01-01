/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '@/vs/workbench/contrib/localHistory/browser/localHistoryCommands.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { IFileService } from '@vswork/platform/files/common/files.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { LocalHistoryFileSystemProvider } from '@/vs/workbench/contrib/localHistory/browser/localHistoryFileSystemProvider.js';

class LocalHistoryContribution extends Disposable {
    constructor(@IFileService files: IFileService) {
        super();
        this._register(
            files.registerProvider(LocalHistoryFileSystemProvider.SCHEMA, new LocalHistoryFileSystemProvider(files))
        );
    }
}

registerWorkbenchContribution2('workbench.contrib.localHistory', LocalHistoryContribution, WorkbenchPhase.BlockRestore);

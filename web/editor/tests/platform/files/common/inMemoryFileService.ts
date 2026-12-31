/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';

import { FileService } from '../../../../../src/vs/platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '../../../../../src/vs/platform/files/common/inMemoryFilesystemProvider.js';
import { NullLogService } from '../../../../../src/vs/platform/log/common/log.js';

/** Creates an isolated in-memory filesystem and registers its resources with `disposables`. */
export function createInMemoryFileService(
    disposables: Pick<DisposableStore, 'add'>,
    scheme: string = Schemas.inMemory
): FileService {
    const fileService = disposables.add(new FileService(new NullLogService()));
    disposables.add(fileService.registerProvider(scheme, disposables.add(new InMemoryFileSystemProvider())));
    return fileService;
}

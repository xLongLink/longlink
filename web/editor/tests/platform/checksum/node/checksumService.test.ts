/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { FileAccess, Schemas } from '@vswork/core/common/network.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { ChecksumService } from '../../../../src/vs/platform/checksum/node/checksumService.js';
import { IFileService } from '../../../../src/vs/platform/files/common/files.js';
import { FileService } from '../../../../src/vs/platform/files/common/fileService.js';
import { DiskFileSystemProvider } from '../../../../src/vs/platform/files/node/diskFileSystemProvider.js';
import { NullLogService } from '../../../../src/vs/platform/log/common/log.js';

suite('Checksum Service', () => {
    let diskFileSystemProvider: DiskFileSystemProvider;
    let fileService: IFileService;

    setup(() => {
        const logService = new NullLogService();
        fileService = new FileService(logService);

        diskFileSystemProvider = new DiskFileSystemProvider(logService);
        fileService.registerProvider(Schemas.file, diskFileSystemProvider);
    });

    teardown(() => {
        diskFileSystemProvider.dispose();
        fileService.dispose();
    });

    test('checksum', async () => {
        const checksumService = new ChecksumService(fileService);

        const checksum = await checksumService.checksum(
            URI.file(FileAccess.asFileUri('vs/platform/checksum/test/node/fixtures/lorem.txt').fsPath)
        );
        assert.ok(
            checksum === 'd/9bMU0ydNCmc/hg8ItWeiLT/ePnf7gyPRQVGpd6tRI' ||
                checksum === 'eJeeTIS0dzi8MZY+nHhjPBVtNbmGqxfVvgEOB4sqVIc'
        ); // depends on line endings git config
    });

    ensureNoDisposablesAreLeakedInTestSuite();
});

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { VSBuffer } from '@vswork/core/common/buffer.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { join } from '@vswork/core/common/path.js';
import { isWeb } from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IFileService, IStat } from '@vswork/platform/files/common/files.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { UriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentityService.js';

import {
    detectEncodingByBOMFromBuffer,
    toCanonicalName,
    UTF8_with_bom,
    UTF16be,
    UTF16le
} from '@/vs/workbench/services/textfile/common/encoding.js';
import { TextFileEditorModelManager } from '@/vs/workbench/services/textfile/common/textFileEditorModelManager.js';
import { ITextFileService } from '@/vs/workbench/services/textfile/common/textfiles.js';
import {
    IWorkingCopyFileService,
    WorkingCopyFileService
} from '@/vs/workbench/services/workingCopy/common/workingCopyFileService.js';
import { WorkingCopyService } from '@/vs/workbench/services/workingCopy/common/workingCopyService.js';
import {
    TestBrowserTextFileServiceWithEncodingOverrides,
    TestInMemoryFileSystemProvider,
    workbenchInstantiationService
} from '@web/editor/tests/workbench/browser/workbenchTestServices.js';
import files from '@web/editor/tests/workbench/services/textfile/common/fixtures/files.js';
import createSuite from '@web/editor/tests/workbench/services/textfile/common/textFileService.io.test.js';

// optimization: we don't need to run this suite in native environment,
// because we have nativeTextFileService.io.test.ts for it,
// so our tests run faster
if (isWeb) {
    suite('Files - BrowserTextFileService i/o', function () {
        const disposables = new DisposableStore();

        let service: ITextFileService;
        let fileProvider: TestInMemoryFileSystemProvider;
        const testDir = 'test';

        createSuite({
            setup: async () => {
                const instantiationService = workbenchInstantiationService(undefined, disposables);

                const logService = new NullLogService();
                const fileService = disposables.add(new FileService(logService));

                fileProvider = disposables.add(new TestInMemoryFileSystemProvider());
                disposables.add(fileService.registerProvider(Schemas.file, fileProvider));

                const collection = new ServiceCollection();
                collection.set(IFileService, fileService);
                collection.set(
                    IWorkingCopyFileService,
                    disposables.add(
                        new WorkingCopyFileService(
                            fileService,
                            disposables.add(new WorkingCopyService()),
                            instantiationService,
                            disposables.add(new UriIdentityService(fileService))
                        )
                    )
                );

                service = disposables.add(
                    instantiationService
                        .createChild(collection)
                        .createInstance(TestBrowserTextFileServiceWithEncodingOverrides)
                );
                disposables.add(<TextFileEditorModelManager>service.files);

                await fileProvider.mkdir(URI.file(testDir));
                for (const fileName in files) {
                    await fileProvider.writeFile(URI.file(join(testDir, fileName)), files[fileName], {
                        create: true,
                        overwrite: false,
                        unlock: false,
                        atomic: false
                    });
                }

                return { service, testDir };
            },

            teardown: () =>
                asPromise(() => {
                    disposables.clear();
                }),

            exists,
            stat,
            readFile,
            detectEncodingByBOM
        });

        async function exists(fsPath: string): Promise<boolean> {
            try {
                await fileProvider.readFile(URI.file(fsPath));
                return true;
            } catch {
                return false;
            }
        }

        async function readFile(fsPath: string): Promise<VSBuffer>;
        async function readFile(fsPath: string, encoding: string): Promise<string>;
        async function readFile(fsPath: string, encoding?: string): Promise<VSBuffer | string> {
            const file = await fileProvider.readFile(URI.file(fsPath));

            if (!encoding) {
                return VSBuffer.wrap(file);
            }

            return new TextDecoder(toCanonicalName(encoding)).decode(file);
        }

        async function stat(fsPath: string): Promise<IStat> {
            return fileProvider.stat(URI.file(fsPath));
        }

        async function detectEncodingByBOM(
            fsPath: string
        ): Promise<typeof UTF16be | typeof UTF16le | typeof UTF8_with_bom | null> {
            try {
                const buffer = await readFile(fsPath);

                return detectEncodingByBOMFromBuffer(buffer.slice(0, 3), 3);
            } catch {
                return null; // ignore errors (like file not found)
            }
        }

        ensureNoDisposablesAreLeakedInTestSuite();
    });
}

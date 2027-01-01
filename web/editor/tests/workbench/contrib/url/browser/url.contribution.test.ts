/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@/vs/base/common/async.js';
import { mock } from '@web/editor/tests/core/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/editor/tests/core/common/utils.js';
import { CommandsRegistry } from '@/vs/platform/commands/common/commands.js';
import { IOpenerService, OpenOptions } from '@/vs/platform/opener/common/opener.js';
import { IQuickInputService } from '@/vs/platform/quickinput/common/quickInput.js';
import { IStorageService } from '@/vs/platform/storage/common/storage.js';
import { TestInstantiationService } from '@web/editor/tests/platform/instantiation/common/instantiationServiceMock.js';

import { TestStorageService } from '@web/editor/tests/workbench/common/workbenchTestServices.js';
import '@/vs/workbench/contrib/url/browser/url.contribution.js';

suite('Open URL action', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('allows contributed external URI openers and preserves the input', async () => {
        const input = 'https://example.com/path%23fragment';
        const opened: { resource: Parameters<IOpenerService['open']>[0]; options: OpenOptions | undefined }[] = [];
        const instantiationService = store.add(new TestInstantiationService());
        instantiationService.stub(
            IQuickInputService,
            new (class extends mock<IQuickInputService>() {
                override input(): Promise<string | undefined> {
                    return Promise.resolve(input);
                }
            })()
        );
        instantiationService.stub(
            IOpenerService,
            new (class extends mock<IOpenerService>() {
                override open(
                    resource: Parameters<IOpenerService['open']>[0],
                    options?: OpenOptions
                ): Promise<boolean> {
                    return asPromise(() => {
                        opened.push({ resource, options });
                        return true;
                    });
                }
            })()
        );
        instantiationService.stub(IStorageService, store.add(new TestStorageService()));

        const command = CommandsRegistry.getCommand('workbench.action.url.openUrl');
        assert.ok(command);
        await instantiationService.invokeFunction(command.handler);

        assert.deepStrictEqual(opened, [{ resource: input, options: { allowContributedOpeners: true } }]);
    });
});

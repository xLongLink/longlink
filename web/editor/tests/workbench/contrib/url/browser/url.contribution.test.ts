/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { IOpenerService, OpenOptions } from '@vswork/platform/opener/common/opener.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { TestStorageService } from '../../../common/workbenchTestServices.js';
import '../../../../../../src/vs/workbench/contrib/url/browser/url.contribution.js';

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

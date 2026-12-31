/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { mainWindow } from '@vswork/core/browser/window.js';
import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Iterable } from '@vswork/core/common/iterator.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ExtensionIdentifier } from '@vswork/platform/extensions/common/extensions.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { TestNotificationService } from '@vswork/platform/tests/notification/common/testNotificationService.js';

import { MainThreadUriOpeners } from '../../../../../src/vs/workbench/api/browser/mainThreadUriOpeners.js';
import { ExtHostUriOpenersShape } from '../../../../../src/vs/workbench/api/common/extHost.protocol.js';
import { IExternalUriOpenerService } from '../../../../../src/vs/workbench/contrib/externalUriOpener/common/externalUriOpenerService.js';
import { IHostService } from '../../../../../src/vs/workbench/services/host/browser/host.js';
import { TestExtensionService, TestStorageService } from '../../common/workbenchTestServices.js';
import { SingleProxyRPCProtocol } from '../common/testRPCProtocol.js';

suite('MainThreadUriOpeners', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('makes the window a link was activated in the active window before an extension opens it, as the extension opens in the active window', async () => {
        const calls: string[] = [];
        const proxy = upcastPartial<ExtHostUriOpenersShape>({
            $openUri: (id, context) =>
                asPromise(() => {
                    calls.push(`open ${id} ${URI.revive(context.resolvedUri).toString()}`);
                })
        });
        const hostService = new (class extends mock<IHostService>() {
            override focus(targetWindow: Window): Promise<void> {
                return asPromise(() => {
                    calls.push(`focus ${targetWindow === mainWindow ? 'source window' : 'other window'}`);
                });
            }
        })();
        const openers = store.add(
            new MainThreadUriOpeners(
                SingleProxyRPCProtocol(proxy),
                store.add(new TestStorageService()),
                upcastPartial<IExternalUriOpenerService>({ registerExternalOpenerProvider: () => Disposable.None }),
                new TestExtensionService(),
                upcastPartial<IOpenerService>({}),
                new TestNotificationService(),
                hostService
            )
        );
        await openers.$registerUriOpener('github.issue', ['https'], new ExtensionIdentifier('github.pr'), 'GitHub');
        const [opener] = await Iterable.asyncToArray(
            openers.getOpeners(URI.parse('https://github.com/microsoft/vscode/issues/1'))
        );
        const href = 'https://github.com/microsoft/vscode/issues/1';

        await opener.openExternalUri(
            href,
            { sourceUri: URI.parse(href), sourceHref: href, sourceWindowId: mainWindow.vscodeWindowId },
            CancellationToken.None
        );
        await opener.openExternalUri(href, { sourceUri: URI.parse(href), sourceHref: href }, CancellationToken.None);

        assert.deepStrictEqual(calls, [
            'focus source window',
            `open github.issue ${href}`,
            // Without a window the link was activated in, as the active window.
            `open github.issue ${href}`
        ]);
    });
});

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { mainWindow } from '@/vs/base/browser/window.js';
import { asPromise } from '@/vs/base/common/async.js';
import { CancellationToken } from '@/vs/base/common/cancellation.js';
import { Iterable } from '@/vs/base/common/iterator.js';
import { Disposable } from '@/vs/base/common/lifecycle.js';
import { URI } from '@/vs/base/common/uri.js';
import { mock, upcastPartial } from '@web/tests/editor/core/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/tests/editor/core/common/utils.js';
import { ExtensionIdentifier } from '@/vs/platform/extensions/common/extensions.js';
import { IOpenerService } from '@/vs/platform/opener/common/opener.js';
import { TestNotificationService } from '@web/tests/editor/platform/notification/common/testNotificationService.js';

import { MainThreadUriOpeners } from '@/vs/workbench/api/browser/mainThreadUriOpeners.js';
import { ExtHostUriOpenersShape } from '@/vs/workbench/api/common/extHost.protocol.js';
import { IExternalUriOpenerService } from '@/vs/workbench/contrib/externalUriOpener/common/externalUriOpenerService.js';
import { IHostService } from '@/vs/workbench/services/host/browser/host.js';
import { TestExtensionService, TestStorageService } from '@web/tests/editor/workbench/common/workbenchTestServices.js';
import { SingleProxyRPCProtocol } from '@web/tests/editor/workbench/api/common/testRPCProtocol.js';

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

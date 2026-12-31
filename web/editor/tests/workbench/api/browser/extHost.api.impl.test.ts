/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { isWindows } from '@vswork/core/common/platform.js';
import { originalFSPath } from '@vswork/core/common/resources.js';
import { URI, UriComponents } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { getTerminalInternalOptions } from '../../../../../src/vs/workbench/api/common/extHost.api.impl.js';
import { nullExtensionDescription } from '../../../../../src/vs/workbench/services/extensions/common/extensions.js';

suite('ExtHost API', function () {
    test('issue #51387: originalFSPath', function () {
        if (isWindows) {
            assert.strictEqual(originalFSPath(URI.file('C:\\test')).charAt(0), 'C');
            assert.strictEqual(originalFSPath(URI.file('c:\\test')).charAt(0), 'c');

            assert.strictEqual(
                originalFSPath(URI.revive(JSON.parse(JSON.stringify(URI.file('C:\\test'))) as UriComponents)).charAt(0),
                'C'
            );
            assert.strictEqual(
                originalFSPath(URI.revive(JSON.parse(JSON.stringify(URI.file('c:\\test'))) as UriComponents)).charAt(0),
                'c'
            );
        }
    });

    test('TerminalOptions.isRemoteResolverTerminal requires terminalRemoteResolver proposal', () => {
        const options = { isRemoteResolverTerminal: true };
        assert.throws(
            () => getTerminalInternalOptions(nullExtensionDescription, options),
            /CANNOT use API proposal: terminalRemoteResolver/
        );
        assert.deepStrictEqual(
            getTerminalInternalOptions(
                { ...nullExtensionDescription, enabledApiProposals: ['terminalRemoteResolver'] },
                options
            ),
            { isRemoteResolverTerminal: true }
        );
    });

    ensureNoDisposablesAreLeakedInTestSuite();
});

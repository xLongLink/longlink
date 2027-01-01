/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/editor/tests/core/common/utils.js';

import { createClipboardPasteEvent } from '@/vs/editor/browser/controller/editContext/clipboardUtils.js';

suite('ClipboardUtils', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('pasting files copied in a file manager uses the browser-provided names', () => {
        // Chromium only exposes the files in this case and withholds the clipboard text
        const files = [
            new File(['hello'], 'example.txt', { type: 'text/plain' }),
            new File(['# hi'], 'notes #1.md', { type: 'text/markdown' })
        ];
        const clipboardData = new DataTransfer();
        for (const file of files) {
            clipboardData.items.add(file);
        }

        const event = createClipboardPasteEvent(new ClipboardEvent('paste', { clipboardData }));

        assert.strictEqual(event.text, 'example.txt\nnotes #1.md');
        assert.strictEqual(event.metadata, null);
    });
});

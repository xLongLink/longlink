// @vitest-environment happy-dom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { resolveObjectURL } from 'node:buffer';
import sinon from 'sinon';
import { afterEach, describe, test } from 'vitest';

import { VSBuffer } from '@/base/common/buffer.js';
import { URI } from '@/base/common/uri.js';
import type { IFileService } from '@/platform/files/common/files.js';
import { downloadFile } from '@/workbench/browser/download.js';
import { upcastPartial } from '@web/tests/editor/core/common/mock.js';

describe('downloadFile', () => {
    const sandbox = sinon.createSandbox();
    afterEach(() => sandbox.restore());

    const bytes = new Uint8Array([1, 2, 3]);
    for (const [kind, source] of [
        ['local resource', URI.file('/images/image.png')],
        ['remote resource', URI.parse('vscode-agent-host://remote/opaque/image?version=1')],
        ['URL', URI.parse('https://example.com/image.png')],
        ['buffer', VSBuffer.wrap(bytes)],
        ['byte array view', new Uint8Array([0, ...bytes, 0]).subarray(1, 4)]
    ] as const) {
        test(`downloads only the requested bytes and basename from a ${kind}`, async () => {
            const readFile = sandbox.stub().resolves({ value: VSBuffer.wrap(bytes) });
            const click = sandbox.stub(window.HTMLAnchorElement.prototype, 'click');

            await downloadFile(source, '../images/image.png', upcastPartial<IFileService>({ readFile }));

            assert.deepStrictEqual(readFile.args, URI.isUri(source) ? [[source]] : []);
            sinon.assert.calledOnce(click);
            const anchor: HTMLAnchorElement = click.firstCall.thisValue;
            assert.strictEqual(anchor.download, 'image.png');
            const blob = resolveObjectURL(anchor.href);
            assert.ok(blob);
            assert.deepStrictEqual(new Uint8Array(await blob.arrayBuffer()), bytes);
        });
    }

    test('propagates a failed read without starting a download', async () => {
        const error = new Error('File unavailable');
        const readFile = sandbox.stub().rejects(error);
        const click = sandbox.stub(window.HTMLAnchorElement.prototype, 'click');

        await assert.rejects(
            downloadFile(URI.file('/missing.png'), 'missing.png', upcastPartial<IFileService>({ readFile })),
            error
        );

        sinon.assert.notCalled(click);
    });
});

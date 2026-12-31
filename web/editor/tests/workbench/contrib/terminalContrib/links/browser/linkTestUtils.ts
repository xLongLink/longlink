/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { deepStrictEqual } from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { hasKey } from '@vswork/core/common/types.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { IFileStatWithPartialMetadata } from '@vswork/platform/files/common/files.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';

import {
    ITerminalLinkDetector,
    TerminalLinkType
} from '../../../../../../../src/vs/workbench/contrib/terminalContrib/links/browser/links.js';

export async function assertLinkHelper(
    text: string,
    expected: ({ uri: URI; range: [number, number][] } | { text: string; range: [number, number][] })[],
    detector: ITerminalLinkDetector,
    expectedType: TerminalLinkType
) {
    detector.xterm.reset();

    // Write the text and wait for the parser to finish
    await new Promise<void>((r) => {
        detector.xterm.write(text, r);
    });
    const buffer = detector.xterm.buffer.active;
    const endLine = buffer.baseY + buffer.cursorY;
    let startLine = endLine;
    const lines = [buffer.getLine(endLine)!];
    while (startLine > 0 && lines[0].isWrapped) {
        lines.unshift(buffer.getLine(--startLine)!);
    }

    // Detect links always on the last line with content
    const actualLinks = (await detector.detect(lines, startLine, endLine)).map((e) => {
        return { link: e.uri?.toString() ?? e.text, type: expectedType, bufferRange: e.bufferRange };
    });
    const expectedLinks = expected.map((e) => {
        return {
            type: expectedType,
            link: hasKey(e, { uri: true }) ? e.uri.toString() : e.text,
            bufferRange: { start: { x: e.range[0][0], y: e.range[0][1] }, end: { x: e.range[1][0], y: e.range[1][1] } }
        };
    });
    deepStrictEqual(actualLinks, expectedLinks);
}

export class TestFileService extends FileService {
    private _files: URI[] | '*' = '*';
    override stat(resource: URI): Promise<IFileStatWithPartialMetadata> {
        return asPromise(() => {
            if (this._files === '*' || this._files.some((e) => e.toString() === resource.toString())) {
                return upcastPartial<IFileStatWithPartialMetadata>({
                    isFile: true,
                    isDirectory: false,
                    isSymbolicLink: false
                });
            }
            throw new Error('ENOENT');
        });
    }
    setFiles(files: URI[] | '*'): void {
        this._files = files;
    }
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { expect, test } from 'bun:test';

import { Lazy } from '@vswork/core/common/lazy.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';

import type { MainThreadDocumentsShape, MainThreadTextEditorsShape } from '../../../../../src/vs/workbench/api/common/extHost.protocol.js';
import { ExtHostDocumentData } from '../../../../../src/vs/workbench/api/common/extHostDocumentData.js';
import { ExtHostTextEditor } from '../../../../../src/vs/workbench/api/common/extHostTextEditor.js';
import { CodeActionKind, MarkdownString, Range, ThemeIcon } from '../../../../../src/vs/workbench/api/common/extHostTypes.js';

test('extension Markdown escapes plain text without escaping explicit markup', () => {
    const md = new MarkdownString('**bold**');
    md.appendText('**bold?**');
    md.appendMarkdown('**bold**');
    expect(md.value).toBe('**bold**\\*\\*bold?\\*\\***bold**');
    expect(md.isTrusted).toBeUndefined();
});

test('extension API constants retain their public class identity', () => {
    expect(ThemeIcon.File).toBeInstanceOf(ThemeIcon);
    expect(ThemeIcon.Folder).toBeInstanceOf(ThemeIcon);
    expect(CodeActionKind.Empty).toBeInstanceOf(CodeActionKind);
    expect(CodeActionKind.RefactorExtract).toBeInstanceOf(CodeActionKind);
    expect(CodeActionKind.Refactor.contains(CodeActionKind.RefactorExtract)).toBe(true);
    expect(CodeActionKind.Refactor.contains(CodeActionKind.QuickFix)).toBe(false);
});

test('extension edits reject overlaps before dispatch and clamp a replacement to the document', async () => {
    const data = new ExtHostDocumentData(new (mock<MainThreadDocumentsShape>())(), URI.file('/example.txt'),
        ['Hello', 'world!'], '\r\n', 3, 'text', false, 'utf8');
    const requests: unknown[] = [];
    const proxy = new class extends mock<MainThreadTextEditorsShape>() {
        override async $tryApplyEdits(...args: Parameters<MainThreadTextEditorsShape['$tryApplyEdits']>) {
            requests.push(args[2]);
            return true;
        }
    }();
    const editor = new ExtHostTextEditor('test', proxy, new NullLogService(), new Lazy(() => data.document), [],
        { cursorStyle: 1, insertSpaces: true, lineNumbers: 1, tabSize: 4, indentSize: 4, originalIndentSize: 'tabSize' }, [], 1);
    try {
        await expect(editor.value.edit(edit => {
            edit.replace(new Range(0, 2, 1, 1), 'a');
            edit.delete(new Range(0, 0, 0, 4));
        })).rejects.toThrow('Overlapping ranges');
        expect(requests).toHaveLength(0);
        await editor.value.edit(edit => edit.replace(new Range(0, 0, Number.MAX_VALUE, Number.MAX_VALUE), 'new'));
        expect(requests).toMatchObject([[{
            text: 'new',
            range: { startLineNumber: 1, startColumn: 1, endLineNumber: 2, endColumn: 7 }
        }]]);
    } finally {
        editor.dispose();
        data.dispose();
    }
});

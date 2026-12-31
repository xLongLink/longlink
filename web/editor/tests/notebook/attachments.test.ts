/* SPDX-License-Identifier: MIT */

import { expect, test } from 'bun:test';

import MarkdownIt from 'markdown-it';

import { activate } from '../../../src/vs/workbench/contrib/notebook/browser/cellAttachmentRenderer';

test('Markdown image attachments resolve only in the cell that owns them', async () => {
    const markdown = new MarkdownIt();
    await activate({
        async getRenderer(id) {
            if (id === 'vscode.markdown-it-renderer') {
                return { extendMarkdownIt: (configure: (md: MarkdownIt) => void) => configure(markdown) };
            }
            return undefined;
        }
    });
    const text = '![plot](attachment:my%20plot.png)';
    const attachments = { 'my plot.png': { 'image/png': 'aGVsbG8=' } };
    expect(markdown.render(text, { outputItem: { metadata: { attachments } } })).toContain(
        'src="data:image/png;base64,aGVsbG8="'
    );
    expect(markdown.render(text, { outputItem: {} })).toContain('src="attachment:my%20plot.png"');
});

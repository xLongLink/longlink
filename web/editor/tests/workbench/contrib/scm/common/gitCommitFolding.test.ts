/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';

import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { FoldingRangeKind } from '@vswork/editor/common/languages.js';
import { createTextModel } from '@vswork/editor/tests/common/testTextModel.js';

import { getGitCommitFoldingRanges } from '../../../../../../src/vs/workbench/contrib/scm/common/gitCommitFolding.js';

suite('Git commit folding', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('empty document returns no folding ranges', () => {
        const ranges = getGitCommitFoldingRanges(store.add(createTextModel('')));

        assert.strictEqual(ranges.length, 0);
    });

    test('single line document returns no folding ranges', () => {
        const ranges = getGitCommitFoldingRanges(store.add(createTextModel('commit message')));

        assert.strictEqual(ranges.length, 0);
    });

    test('single comment line returns no folding ranges', () => {
        const ranges = getGitCommitFoldingRanges(store.add(createTextModel('# Comment')));

        assert.strictEqual(ranges.length, 0);
    });

    test('two comment lines create one folding range', () => {
        const content = '# Comment 1\n# Comment 2';
        const ranges = getGitCommitFoldingRanges(store.add(createTextModel(content)));

        assert.strictEqual(ranges.length, 1);
        assert.strictEqual(ranges[0].start, 1);
        assert.strictEqual(ranges[0].end, 2);
        assert.strictEqual(ranges[0].kind, FoldingRangeKind.Comment);
    });

    test('multiple comment lines create one folding range', () => {
        const content = '# Comment 1\n# Comment 2\n# Comment 3\n# Comment 4';
        const ranges = getGitCommitFoldingRanges(store.add(createTextModel(content)));

        assert.strictEqual(ranges.length, 1);
        assert.strictEqual(ranges[0].start, 1);
        assert.strictEqual(ranges[0].end, 4);
        assert.strictEqual(ranges[0].kind, FoldingRangeKind.Comment);
    });

    test('comment block followed by content', () => {
        const content = '# Comment 1\n# Comment 2\nCommit message';
        const ranges = getGitCommitFoldingRanges(store.add(createTextModel(content)));

        assert.strictEqual(ranges.length, 1);
        assert.strictEqual(ranges[0].start, 1);
        assert.strictEqual(ranges[0].end, 2);
        assert.strictEqual(ranges[0].kind, FoldingRangeKind.Comment);
    });

    test('comment block at end of document', () => {
        const content = 'Commit message\n\n# Comment 1\n# Comment 2';
        const ranges = getGitCommitFoldingRanges(store.add(createTextModel(content)));

        assert.strictEqual(ranges.length, 1);
        assert.strictEqual(ranges[0].start, 3);
        assert.strictEqual(ranges[0].end, 4);
        assert.strictEqual(ranges[0].kind, FoldingRangeKind.Comment);
    });

    test('multiple separated comment blocks', () => {
        const content = '# Comment 1\n# Comment 2\n\nCommit message\n\n# Comment 3\n# Comment 4';
        const ranges = getGitCommitFoldingRanges(store.add(createTextModel(content)));

        assert.strictEqual(ranges.length, 2);
        assert.strictEqual(ranges[0].start, 1);
        assert.strictEqual(ranges[0].end, 2);
        assert.strictEqual(ranges[0].kind, FoldingRangeKind.Comment);
        assert.strictEqual(ranges[1].start, 6);
        assert.strictEqual(ranges[1].end, 7);
        assert.strictEqual(ranges[1].kind, FoldingRangeKind.Comment);
    });

    test('single diff line returns no folding ranges', () => {
        const ranges = getGitCommitFoldingRanges(store.add(createTextModel('diff --git a/file.txt b/file.txt')));

        assert.strictEqual(ranges.length, 0);
    });

    test('diff block with content creates folding range', () => {
        const content = 'diff --git a/file.txt b/file.txt\nindex 1234..5678\n--- a/file.txt\n+++ b/file.txt';
        const ranges = getGitCommitFoldingRanges(store.add(createTextModel(content)));

        assert.strictEqual(ranges.length, 1);
        assert.strictEqual(ranges[0].start, 1);
        assert.strictEqual(ranges[0].end, 4);
        assert.strictEqual(ranges[0].kind, undefined); // Diff blocks don't have a specific kind
    });

    test('multiple diff blocks', () => {
        const content = [
            'diff --git a/file1.txt b/file1.txt',
            '--- a/file1.txt',
            '+++ b/file1.txt',
            'diff --git a/file2.txt b/file2.txt',
            '--- a/file2.txt',
            '+++ b/file2.txt'
        ].join('\n');
        const ranges = getGitCommitFoldingRanges(store.add(createTextModel(content)));

        assert.strictEqual(ranges.length, 2);
        assert.strictEqual(ranges[0].start, 1);
        assert.strictEqual(ranges[0].end, 3);
        assert.strictEqual(ranges[1].start, 4);
        assert.strictEqual(ranges[1].end, 6);
    });

    test('diff block at end of document', () => {
        const content = [
            'Commit message',
            '',
            'diff --git a/file.txt b/file.txt',
            '--- a/file.txt',
            '+++ b/file.txt'
        ].join('\n');
        const ranges = getGitCommitFoldingRanges(store.add(createTextModel(content)));

        assert.strictEqual(ranges.length, 1);
        assert.strictEqual(ranges[0].start, 3);
        assert.strictEqual(ranges[0].end, 5);
    });

    test('realistic git commit message with comments and verbose diff', () => {
        const content = [
            'Add folding support for git commit messages',
            '',
            '# Please enter the commit message for your changes. Lines starting',
            "# with '#' will be ignored, and an empty message aborts the commit.",
            '#',
            '# On branch main',
            '# Changes to be committed:',
            '#\tmodified:   extension.ts',
            '#\tnew file:   foldingProvider.ts',
            '#',
            '# ------------------------ >8 ------------------------',
            '# Do not modify or remove the line above.',
            '# Everything below it will be ignored.',
            'diff --git a/extensions/git-base/src/extension.ts b/extensions/git-base/src/extension.ts',
            'index 17ffb89..453d8f7 100644',
            '--- a/extensions/git-base/src/extension.ts',
            '+++ b/extensions/git-base/src/extension.ts',
            '@@ -3,14 +3,20 @@',
            ' *  Licensed under the MIT License.',
            "-import { ExtensionContext } from 'vscode';",
            "+import { ExtensionContext, languages } from 'vscode';",
            'diff --git a/extensions/git-base/src/foldingProvider.ts b/extensions/git-base/src/foldingProvider.ts',
            'new file mode 100644',
            'index 0000000..2c4a9c3',
            '--- /dev/null',
            '+++ b/extensions/git-base/src/foldingProvider.ts'
        ].join('\n');
        const ranges = getGitCommitFoldingRanges(store.add(createTextModel(content)));

        // Should have one comment block and two diff blocks
        assert.strictEqual(ranges.length, 3);

        // Comment block (lines 2-12)
        assert.strictEqual(ranges[0].start, 3);
        assert.strictEqual(ranges[0].end, 13);
        assert.strictEqual(ranges[0].kind, FoldingRangeKind.Comment);

        // First diff block (lines 13-20)
        assert.strictEqual(ranges[1].start, 14);
        assert.strictEqual(ranges[1].end, 21);
        assert.strictEqual(ranges[1].kind, undefined);

        // Second diff block (lines 21-25)
        assert.strictEqual(ranges[2].start, 22);
        assert.strictEqual(ranges[2].end, 26);
        assert.strictEqual(ranges[2].kind, undefined);
    });

    test('mixed comment and diff content', () => {
        const content = [
            'Fix bug in parser',
            '',
            '# Comment 1',
            '# Comment 2',
            '',
            'diff --git a/file.txt b/file.txt',
            '--- a/file.txt',
            '+++ b/file.txt',
            '',
            '# Comment 3',
            '# Comment 4'
        ].join('\n');
        const ranges = getGitCommitFoldingRanges(store.add(createTextModel(content)));

        assert.strictEqual(ranges.length, 3);

        // First comment block
        assert.strictEqual(ranges[0].start, 3);
        assert.strictEqual(ranges[0].end, 4);
        assert.strictEqual(ranges[0].kind, FoldingRangeKind.Comment);

        // Diff block
        assert.strictEqual(ranges[1].start, 6);
        assert.strictEqual(ranges[1].end, 9);
        assert.strictEqual(ranges[1].kind, undefined);

        // Second comment block
        assert.strictEqual(ranges[2].start, 10);
        assert.strictEqual(ranges[2].end, 11);
        assert.strictEqual(ranges[2].kind, FoldingRangeKind.Comment);
    });
});

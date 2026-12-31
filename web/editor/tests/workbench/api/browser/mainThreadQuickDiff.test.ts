/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Event } from '@vswork/core/common/event.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { LineRange } from '@vswork/editor/common/core/ranges/lineRange.js';
import { DetailedLineRangeMapping } from '@vswork/editor/common/diff/rangeMapping.js';

import { MainThreadQuickDiff } from '../../../../../src/vs/workbench/api/browser/mainThreadQuickDiff.js';
import { ExtHostQuickDiffShape, ITextEditorDiffInformation } from '../../../../../src/vs/workbench/api/common/extHost.protocol.js';
import { IQuickDiffModelService, QuickDiffModel } from '../../../../../src/vs/workbench/contrib/scm/browser/quickDiffModel.js';
import { IQuickDiffService } from '../../../../../src/vs/workbench/contrib/scm/common/quickDiff.js';
import { IExtHostContext } from '../../../../../src/vs/workbench/services/extensions/common/extHostCustomers.js';

suite('MainThreadQuickDiff', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('reports the primary SCM diff', async () => {
        const modifiedUri = URI.file('/workspace/scm.md');
        const scmOriginalUri = URI.parse('git:/workspace/scm.md');

        const scmChange = new DetailedLineRangeMapping(new LineRange(1, 2), new LineRange(1, 2), undefined);

        const quickDiffModel = upcastPartial<QuickDiffModel>({
            changesVersionId: 7,
            onDidChange: Event.None,
            getQuickDiffResults: () =>
                [
                    { providerKind: 'primary', original: scmOriginalUri, modified: modifiedUri, changes2: [scmChange] }
                ] as unknown as ReturnType<QuickDiffModel['getQuickDiffResults']>
        });
        const quickDiffModelService = new (class extends mock<IQuickDiffModelService>() {
            override createQuickDiffModelReference() {
                return { object: quickDiffModel, dispose: () => {} };
            }
        })();
        const quickDiffService = new (class extends mock<IQuickDiffService>() {})();

        const received = new Map<number, ITextEditorDiffInformation | undefined>();
        const proxy = new (class extends mock<ExtHostQuickDiffShape>() {
            override $acceptSourceControlDiffInformation(
                handle: number,
                diffInformation: ITextEditorDiffInformation | undefined
            ): void {
                received.set(handle, diffInformation);
            }
        })();
        const extHostContext = upcastPartial<IExtHostContext>({ getProxy: () => proxy as never });

        const mainThreadQuickDiff = store.add(
            new MainThreadQuickDiff(extHostContext, quickDiffService, quickDiffModelService)
        );

        // Default subscriber (includeChatEdits omitted) receives primary SCM diff.
        await mainThreadQuickDiff.$createSourceControlDiffInformation(1, modifiedUri);
        const scmInfo = received.get(1);
        assert.ok(scmInfo);
        assert.strictEqual(URI.revive(scmInfo.original)?.toString(), scmOriginalUri.toString());
        assert.strictEqual(scmInfo.documentVersion, 7);
        assert.deepStrictEqual(scmInfo.changes, [[1, 2, 1, 2]]);
    });
});

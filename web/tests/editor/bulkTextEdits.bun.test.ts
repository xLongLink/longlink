import { expect, mock, test } from 'bun:test';

import { CancellationToken } from '@/base/common/cancellation.js';
import { URI } from '@/base/common/uri.js';
import type { ICodeEditor } from '@/editor/browser/editorBrowser.js';
import { ResourceTextEdit } from '@/editor/browser/services/bulkEditService.js';
import { Range } from '@/editor/common/core/range.js';
import { ITextModel } from '@/editor/common/model.js';
import type { IEditorWorkerService } from '@/editor/common/services/editorWorker.js';
import type { IModelService } from '@/editor/common/services/model.js';
import type { IResolvedTextEditorModel, ITextModelService } from '@/editor/common/services/resolverService.js';
import { type IUndoRedoService, UndoRedoGroup } from '@/platform/undoRedo/common/undoRedo.js';
import { BulkTextEdits } from '@/workbench/contrib/bulkEdit/browser/bulkTextEdits.js';
import { upcastPartial } from '@web/tests/editor/core/common/mock.js';

function reference(path: string) {
    const textEditorModel = upcastPartial<ITextModel>({ uri: URI.file(path) });
    return { object: upcastPartial<IResolvedTextEditorModel>({ textEditorModel }), dispose: mock(() => {}) };
}

test.each(['resolution', 'minimization'])('releases early and late models after failed %s', async (failure) => {
    const early = reference('/early');
    const active = reference('/active');
    const late = reference('/late');
    const pending = Promise.withResolvers<typeof late>();
    const error = new Error(failure);
    const pushElement = mock(() => {});
    const edits = [early, active, late].map(
        ({ object }) => new ResourceTextEdit(object.textEditorModel.uri, { range: new Range(1, 1, 1, 1), text: 'x' })
    );
    const bulk = new BulkTextEdits(
        'Edit',
        'test',
        upcastPartial<ICodeEditor>({ getModel: () => active.object.textEditorModel }),
        UndoRedoGroup.None,
        undefined,
        { report: () => {} },
        CancellationToken.None,
        edits,
        true,
        true,
        upcastPartial<IEditorWorkerService>({ computeMoreMinimalEdits: () => Promise.reject(error) }),
        upcastPartial<IModelService>({}),
        upcastPartial<ITextModelService>({
            createModelReference(uri) {
                if (uri.path === '/early') return Promise.resolve(early);
                if (uri.path === '/late') return pending.promise;
                return failure === 'resolution' ? Promise.reject(error) : Promise.resolve(active);
            }
        }),
        upcastPartial<IUndoRedoService>({ pushElement })
    );

    await expect(bulk.apply()).rejects.toBe(error);
    expect(early.dispose).toHaveBeenCalledTimes(1);
    expect(active.dispose).toHaveBeenCalledTimes(failure === 'resolution' ? 0 : 1);

    pending.resolve(late);
    await pending.promise;
    expect(late.dispose).toHaveBeenCalledTimes(1);
    expect(pushElement).not.toHaveBeenCalled();
});

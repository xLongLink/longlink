import { expect, mock, spyOn, test } from 'bun:test';

import { Emitter } from '@/base/common/event';
import { FileAccess } from '@/base/common/network';
import { URI } from '@/base/common/uri';
import type { IEditorWorkerService } from '@/editor/common/services/editorWorker';
import type { IWebWorkerService } from '@/platform/webWorker/browser/webWorkerService';
import { NotebookEditorWorkerServiceImpl } from '@/workbench/contrib/notebook/browser/services/notebookWorkerServiceImpl';
import { NotebookCellsChangeType } from '@/workbench/contrib/notebook/common/notebookCommon';
import type { INotebookService } from '@/workbench/contrib/notebook/common/notebookService';

test('workspace comparisons stay in the IDE and reject stale results without starting a worker', async () => {
    const model = { versionId: 1, createSnapshot: () => ({ cells: [], metadata: {} }) };
    const workspaceDiff = mock(async () => ({ changes: [], quitEarly: false }));
    const createWorkerClient = mock();
    const service = new NotebookEditorWorkerServiceImpl(
        { getNotebookTextModel: () => model } as unknown as INotebookService,
        { workspaceDiff } as unknown as IEditorWorkerService,
        { createWorkerClient } as unknown as IWebWorkerService
    );
    try {
        const diff = service.computeDiff(URI.parse('vswork-git:/a'), URI.parse('vswork:/a'));
        model.versionId++;

        await expect(diff).rejects.toThrow('Canceled');
        expect(workspaceDiff).toHaveBeenCalledTimes(1);
        expect(createWorkerClient).not.toHaveBeenCalled();
    } finally {
        service.dispose();
    }
});

test('one worker tracks existing and inserted cells until the notebook or service closes', async () => {
    const uri = URI.parse('untitled:/a');
    const edits = new Emitter<unknown>();
    const insertedEdits = new Emitter<unknown>();
    const changes = new Emitter<unknown>();
    const close = new Emitter<void>();
    const cell = {
        handle: 1,
        uri,
        textBuffer: { getLinesContent: () => [''], getEOL: () => '\n' },
        outputs: [],
        onDidChangeContent: edits.event
    };
    const model = {
        cells: [cell],
        transientOptions: {},
        onDidChangeContent: changes.event,
        onWillDispose: close.event
    };
    const proxy = {
        $acceptNewModel: mock(),
        $acceptModelChanged: mock(),
        $acceptCellModelChanged: mock(),
        $acceptRemovedModel: mock(),
        $canPromptRecommendation: async () => true,
        $computeDiff: mock()
    };
    const dispose = mock();
    const createWorkerClient = mock(() => ({ proxy, dispose }));
    const location = spyOn(FileAccess, 'asBrowserUri').mockReturnValue(URI.file('/worker.js'));
    const service = new NotebookEditorWorkerServiceImpl(
        { getNotebookTextModel: () => model } as unknown as INotebookService,
        {} as IEditorWorkerService,
        { createWorkerClient } as unknown as IWebWorkerService
    );
    try {
        await service.canPromptRecommendation(uri);
        await service.computeDiff(uri, uri);
        const added = { ...cell, handle: 2, onDidChangeContent: insertedEdits.event };
        changes.fire({ rawEvents: [{ kind: NotebookCellsChangeType.ModelChange, changes: [[1, 0, [added]]] }] });
        edits.fire({ type: 'model', event: { versionId: 2 } });
        insertedEdits.fire({ type: 'model', event: { versionId: 3 } });

        expect(createWorkerClient).toHaveBeenCalledTimes(1);
        expect(proxy.$acceptNewModel).toHaveBeenCalledTimes(1);
        expect(proxy.$acceptCellModelChanged.mock.calls).toEqual([
            [uri.toString(), 1, { versionId: 2 }],
            [uri.toString(), 2, { versionId: 3 }]
        ]);
        close.fire();
        expect(edits.hasListeners()).toBe(false);
        expect(insertedEdits.hasListeners()).toBe(false);
        expect(proxy.$acceptRemovedModel).toHaveBeenCalledWith(uri.toString());
        expect(dispose).not.toHaveBeenCalled();

        await service.canPromptRecommendation(uri);
        expect(proxy.$acceptNewModel).toHaveBeenCalledTimes(2);
        service.dispose();
        expect(edits.hasListeners()).toBe(false);
        expect(dispose).toHaveBeenCalledTimes(1);
    } finally {
        service.dispose();
        location.mockRestore();
        edits.dispose();
        insertedEdits.dispose();
        changes.dispose();
        close.dispose();
    }
});

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise, DeferredPromise } from '@vswork/core/common/async.js';
import { createStringDataTransferItem, VSDataTransfer } from '@vswork/core/common/dataTransfer.js';
import { HierarchicalKind } from '@vswork/core/common/hierarchicalKind.js';
import { Mimes } from '@vswork/core/common/mime.js';
import { isLinux, isNative } from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IActionWidgetService } from '@vswork/platform/actionWidget/browser/actionWidget.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import { IProgressService } from '@vswork/platform/progress/common/progress.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import sinon from 'sinon';

import { IBulkEditService, ResourceEdit, ResourceTextEdit } from '../../../../../../src/vs/editor/browser/services/bulkEditService.js';
import { DocumentPasteEditProvider, WorkspaceEdit } from '../../../../../../src/vs/editor/common/languages.js';
import { CopyPasteController } from '../../../../../../src/vs/editor/contrib/dropOrPasteInto/browser/copyPasteController.js';
import { withAsyncTestCodeEditor } from '../../../browser/testCodeEditor.js';

suite('CopyPasteController - paste edit session', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    (isLinux && isNative ? test : test.skip)(
        'does not mix PRIMARY text with Explorer resources, but still pastes the resources from an empty event',
        async () => {
            const resource = URI.file('/other.txt');
            const received: { text?: string; uriList?: string }[] = [];
            await withAsyncTestCodeEditor('', {}, async (editor, _viewModel, instantiationService) => {
                instantiationService.stub(createDecorator<{ add(): () => void }>('IEditorCancelService'), {
                    add: () => () => {}
                });
                instantiationService.stub(IBulkEditService, {});
                instantiationService.stub(IQuickInputService, {});
                instantiationService.stub(IProgressService, {});
                await instantiationService.get(IClipboardService).writeResources([resource]);

                const provider: DocumentPasteEditProvider = {
                    copyMimeTypes: [],
                    pasteMimeTypes: [Mimes.text, Mimes.uriList],
                    providedPasteEditKinds: [],
                    async provideDocumentPasteEdits(_model, _selections, data) {
                        received.push({
                            text: await data.get(Mimes.text)?.asString(),
                            uriList: await data.get(Mimes.uriList)?.asString()
                        });
                        return undefined;
                    }
                };
                const controller = disposables.add(instantiationService.createInstance(CopyPasteController, editor));
                const selection = new VSDataTransfer();
                selection.append(Mimes.text, createStringDataTransferItem('beta'));
                for (const transfer of [selection, new VSDataTransfer()]) {
                    controller['doPasteInline']([provider], editor.getSelections(), transfer, undefined, undefined);
                    await controller.finishedPaste();
                }
            });
            assert.deepStrictEqual(received, [
                { text: 'beta', uriList: undefined },
                { text: undefined, uriList: resource.toString() }
            ]);
        }
    );

    for (const endInteraction of [
        'dismiss',
        'cursor',
        'content',
        'model',
        'dispose',
        'noSelector',
        'singleEdit',
        'cancelReplacement',
        'failedUndo'
    ] as const) {
        let name = `resolves alternatives after the initial paste and releases edits on ${endInteraction}`;
        switch (endInteraction) {
            case 'noSelector':
                name = 'releases edits after paste when the selector is disabled';
                break;
            case 'singleEdit':
                name = 'releases edits after paste when there are no alternatives';
                break;
            case 'cancelReplacement':
                name = 'releases transferred edits when alternative resolution is cancelled';
                break;
            case 'failedUndo':
                name = 'releases transferred edits when undo fails';
                break;
        }
        test(name, async () => {
            await withAsyncTestCodeEditor(
                '',
                {
                    pasteAs: {
                        enabled: true,
                        showPasteSelector: endInteraction === 'noSelector' ? 'never' : 'afterPaste'
                    }
                },
                async (editor, _viewModel, instantiationService) => {
                    instantiationService.stub(createDecorator<{ add(): () => void }>('IEditorCancelService'), {
                        add: () => () => {}
                    });
                    let selectEdit: ((index: number) => Promise<void>) | undefined;
                    instantiationService.stub(
                        IActionWidgetService,
                        new (class extends mock<IActionWidgetService>() {
                            override show: IActionWidgetService['show'] = (_user, _preview, items, delegate) => {
                                selectEdit = async (index) => {
                                    await delegate.onSelect(items[index].item!);
                                };
                            };
                            override hide() {}
                        })()
                    );
                    instantiationService.stub(
                        IBulkEditService,
                        new (class extends mock<IBulkEditService>() {
                            override apply(edit: ResourceEdit[] | WorkspaceEdit) {
                                return asPromise(() => {
                                    const textEdits = (Array.isArray(edit) ? edit : edit.edits).map((edit) => {
                                        assert.ok(ResourceTextEdit.is(edit));
                                        return {
                                            range: edit.textEdit.range,
                                            text: edit.textEdit.text
                                        };
                                    });
                                    editor.getModel().pushStackElement();
                                    editor.getModel().pushEditOperations(editor.getSelections(), textEdits, () => null);
                                    editor.getModel().pushStackElement();
                                    return { isApplied: true, ariaSummary: '' };
                                });
                            }
                        })()
                    );
                    instantiationService.stub(IQuickInputService, new (class extends mock<IQuickInputService>() {})());
                    instantiationService.stub(IProgressService, new (class extends mock<IProgressService>() {})());

                    let released = 0;
                    let resolves = 0;
                    const resolveStarted = new DeferredPromise<void>();
                    const finishResolve = new DeferredPromise<void>();
                    const plainKind = new HierarchicalKind('text.plain');
                    const provider: DocumentPasteEditProvider = {
                        copyMimeTypes: [],
                        pasteMimeTypes: ['text/plain'],
                        providedPasteEditKinds: [plainKind],
                        provideDocumentPasteEdits() {
                            return asPromise(() => {
                                return {
                                    edits: [
                                        {
                                            title: 'Resolve test',
                                            insertText: 'UNRESOLVED',
                                            kind: new HierarchicalKind('test'),
                                            yieldTo: [{ kind: plainKind }]
                                        },
                                        { title: 'Plain text', insertText: 'PLAIN', kind: plainKind }
                                    ].slice(endInteraction === 'singleEdit' ? 1 : 0),
                                    dispose: () => {
                                        ++released;
                                    }
                                };
                            });
                        },
                        async resolveDocumentPasteEdit(edit) {
                            assert.strictEqual(released, 0, 'Provider edits must still be cached during resolve');
                            ++resolves;
                            if (endInteraction === 'cancelReplacement' && edit.title === 'Resolve test') {
                                void resolveStarted.complete();
                                await finishResolve.p;
                            }
                            return {
                                ...edit,
                                insertText: edit.title === 'Resolve test' ? 'RESOLVED' : edit.insertText
                            };
                        }
                    };
                    const controller = disposables.add(
                        instantiationService.createInstance(CopyPasteController, editor)
                    );
                    const dataTransfer = new VSDataTransfer();
                    dataTransfer.append('text/plain', createStringDataTransferItem('PLAIN'));
                    // The test editor has no clipboard view, so start the inline paste directly.
                    controller['doPasteInline']([provider], editor.getSelections(), dataTransfer, undefined, undefined);
                    const applied = await controller.finishedPaste();
                    if (endInteraction === 'noSelector' || endInteraction === 'singleEdit') {
                        assert.deepStrictEqual(
                            { text: editor.getValue(), released, resolves, applied },
                            { text: 'PLAIN', released: 1, resolves: 1, applied: true }
                        );
                        return;
                    }
                    assert.deepStrictEqual(
                        { text: editor.getValue(), released, resolves, applied },
                        { text: 'PLAIN', released: 0, resolves: 1, applied: true }
                    );

                    controller.changePasteType();
                    assert.ok(selectEdit);
                    if (endInteraction === 'failedUndo') {
                        const undo = sinon.stub(editor.getModel(), 'undo').rejects(new Error('Undo failed'));
                        try {
                            await assert.rejects(selectEdit(1), /Undo failed/);
                        } finally {
                            undo.restore();
                        }
                        controller.clearWidgets();
                        assert.strictEqual(released, 1);
                        return;
                    }
                    if (endInteraction === 'cancelReplacement') {
                        const selection = selectEdit(1);
                        await resolveStarted.p;
                        editor.getModel().setValue('changed');
                        void finishResolve.complete();
                        await selection;
                        controller.clearWidgets();
                        assert.deepStrictEqual({ text: editor.getValue(), released }, { text: 'changed', released: 1 });
                        return;
                    }
                    await selectEdit(1);
                    assert.deepStrictEqual(
                        { text: editor.getValue(), released, resolves },
                        { text: 'RESOLVED', released: 0, resolves: 2 }
                    );

                    controller.changePasteType();
                    await selectEdit(0);
                    assert.deepStrictEqual(
                        { text: editor.getValue(), released, resolves },
                        { text: 'PLAIN', released: 0, resolves: 3 }
                    );

                    switch (endInteraction) {
                        case 'dismiss':
                            controller.clearWidgets();
                            break;
                        case 'cursor':
                            editor.setPosition({ lineNumber: 1, column: 2 });
                            break;
                        case 'content':
                            editor.getModel().setValue('changed');
                            break;
                        case 'model':
                            editor.setModel(null);
                            break;
                        case 'dispose':
                            controller.dispose();
                            break;
                    }
                    controller.clearWidgets();
                    assert.strictEqual(released, 1);
                }
            );
        });
    }

    test('finishedPaste reports cancellation of an explicit paste', async () => {
        await withAsyncTestCodeEditor('', {}, async (editor, _viewModel, instantiationService) => {
            instantiationService.stub(createDecorator<{ add(): () => void }>('IEditorCancelService'), {
                add: () => () => {}
            });
            instantiationService.stub(IBulkEditService, {});
            instantiationService.stub(IQuickInputService, {});
            instantiationService.stub(IProgressService, {
                withProgress: async (_options, task) => task({ report: () => {} })
            });
            const controller = disposables.add(instantiationService.createInstance(CopyPasteController, editor));
            const entered = new DeferredPromise<void>();
            const finish = new DeferredPromise<void>();
            const provider: DocumentPasteEditProvider = {
                id: 'test',
                copyMimeTypes: [],
                pasteMimeTypes: ['text/plain'],
                providedPasteEditKinds: [],
                async provideDocumentPasteEdits() {
                    void entered.complete();
                    await finish.p;
                    return undefined;
                }
            };
            const dataTransfer = new VSDataTransfer();
            dataTransfer.append('text/plain', createStringDataTransferItem('PLAIN'));
            controller['showPasteAsPick'](
                { providerId: provider.id! },
                [provider],
                editor.getSelections(),
                dataTransfer,
                undefined
            );
            await entered.p;
            const pendingPaste = controller.finishedPaste();
            editor.getModel().setValue('Changed draft');
            await finish.complete();

            assert.deepStrictEqual(
                { text: editor.getValue(), applied: await pendingPaste },
                { text: 'Changed draft', applied: false }
            );
        });
    });
});

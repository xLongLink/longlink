/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import { Disposable, IDisposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { RedoCommand, UndoCommand } from '@vswork/editor/browser/editorExtensions.js';
import { ICodeEditorService } from '@vswork/editor/browser/services/codeEditorService.js';
import { ContextKeyValue } from '@vswork/platform/contextkey/common/contextkey.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { ILogService, NullLogService } from '@vswork/platform/log/common/log.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { IVisibleEditorPane } from '../../../../../../src/vs/workbench/common/editor.js';
import { EditorInput } from '../../../../../../src/vs/workbench/common/editor/editorInput.js';
import { CustomEditorInput } from '../../../../../../src/vs/workbench/contrib/customEditor/browser/customEditorInput.js';
import { CustomEditorService } from '../../../../../../src/vs/workbench/contrib/customEditor/browser/customEditors.js';
import {
    CONTEXT_ACTIVE_CUSTOM_EDITOR_ID,
    ICustomEditorCompatibleInput
} from '../../../../../../src/vs/workbench/contrib/customEditor/common/customEditor.js';
import {
    IEditorGroup,
    IEditorGroupContextKeyProvider,
    IEditorGroupsService
} from '../../../../../../src/vs/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../../../../src/vs/workbench/services/editor/common/editorService.js';
import { TestEditorInput } from '../../../browser/workbenchTestServices.js';

suite('CustomEditorService', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    test('activeCustomEditorId reports built-in editors that replaced a custom editor', () => {
        const contextKeyProviders = new Map<string, IEditorGroupContextKeyProvider<ContextKeyValue>>();
        const editorGroupsService = new (class extends mock<IEditorGroupsService>() {
            override registerContextKeyProvider<T extends ContextKeyValue>(
                provider: IEditorGroupContextKeyProvider<T>
            ): IDisposable {
                contextKeyProviders.set(provider.contextKey.key, provider);
                return Disposable.None;
            }
        })();
        const fileService = new (class extends mock<IFileService>() {
            override readonly onDidRunOperation = Event.None;
        })();
        disposables.add(
            new CustomEditorService(fileService, new (class extends mock<IEditorService>() {})(), editorGroupsService)
        );

        class CompatibleEditorInput extends TestEditorInput implements ICustomEditorCompatibleInput {
            readonly customEditorViewType = 'test.replacedCustomEditor';
        }
        const activeCustomEditorId = (input: EditorInput) =>
            contextKeyProviders.get(CONTEXT_ACTIVE_CUSTOM_EDITOR_ID.key)?.getGroupContextKeyValue(
                new (class extends mock<IEditorGroup>() {
                    override readonly activeEditorPane = new (class extends mock<IVisibleEditorPane>() {
                        override readonly input = input;
                    })();
                })()
            );

        assert.deepStrictEqual(
            {
                compatible: activeCustomEditorId(
                    disposables.add(new CompatibleEditorInput(URI.file('/test/pic.png'), 'testEditor'))
                ),
                other: activeCustomEditorId(
                    disposables.add(new TestEditorInput(URI.file('/test/readme.md'), 'testEditor'))
                )
            },
            { compatible: 'test.replacedCustomEditor', other: '' }
        );
    });

    test('blocks workbench undo and redo when active custom editor is read-only', () => {
        const editorGroupsService = new (class extends mock<IEditorGroupsService>() {
            override registerContextKeyProvider(): IDisposable {
                return Disposable.None;
            }
        })();
        const fileService = new (class extends mock<IFileService>() {
            override readonly onDidRunOperation = Event.None;
        })();
        let readonly = true;
        const calls: string[] = [];
        const activeEditor = Object.create(CustomEditorInput.prototype) as CustomEditorInput;
        Object.assign(activeEditor, {
            isReadonly: () => readonly,
            undo: () => {
                calls.push('undo');
            },
            redo: () => {
                calls.push('redo');
            }
        });
        const editorService = new (class extends mock<IEditorService>() {
            override readonly activeEditor = activeEditor;
            override readonly activeEditorPane = undefined;
        })();
        disposables.add(new CustomEditorService(fileService, editorService, editorGroupsService));

        const instantiationService = disposables.add(new TestInstantiationService());
        instantiationService.stub(ILogService, new NullLogService());
        instantiationService.stub(ICodeEditorService, { getFocusedCodeEditor: () => null });
        instantiationService.stub(IEditorService, editorService);
        instantiationService.invokeFunction((accessor) => {
            Promise.resolve(UndoCommand.runCommand(accessor, {})).catch(onUnexpectedError);
            Promise.resolve(RedoCommand.runCommand(accessor, {})).catch(onUnexpectedError);
        });
        assert.deepStrictEqual(calls, []);

        readonly = false;
        instantiationService.invokeFunction((accessor) => {
            Promise.resolve(UndoCommand.runCommand(accessor, {})).catch(onUnexpectedError);
            Promise.resolve(RedoCommand.runCommand(accessor, {})).catch(onUnexpectedError);
        });
        assert.deepStrictEqual(calls, ['undo', 'redo']);
    });
});

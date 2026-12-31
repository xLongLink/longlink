/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Emitter, Event } from '@vswork/core/common/event.js';
import { Schemas } from '@vswork/core/common/network.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { isIMenuItem, MenuId, MenuRegistry } from '@vswork/platform/actions/common/actions.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { ContextKeyService } from '@vswork/platform/contextkey/browser/contextKeyService.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { testIWorkspace } from '@vswork/platform/tests/workspace/common/testWorkspace.js';
import {
    IWorkspaceContextService,
    type IWorkspaceFoldersChangeEvent,
    toWorkspaceFolder,
    WorkbenchMode,
    WorkbenchState
} from '@vswork/platform/workspace/common/workspace.js';
import '../../../../src/vs/workbench/browser/actions/layoutActions.js';
import '../../../../src/vs/workbench/browser/parts/auxiliarybar/auxiliaryBarActions.js';
import { WorkbenchContextKeysHandler } from '../../../../src/vs/workbench/browser/contextkeys.js';
import { DEFAULT_EDITOR_PART_OPTIONS } from '../../../../src/vs/workbench/browser/parts/editor/editor.js';
import {
    canSwitchUntitledEditor,
    VirtualWorkspaceContext,
    WorkbenchModeContext,
    WorkbenchScopeContext,
    WorkspaceHasVirtualContentContext
} from '../../../../src/vs/workbench/common/contextkeys.js';
import { DEFAULT_EDITOR_ASSOCIATION, EditorInputCapabilities } from '../../../../src/vs/workbench/common/editor.js';
import { EditorInput } from '../../../../src/vs/workbench/common/editor/editorInput.js';
import { SideBySideEditorInput } from '../../../../src/vs/workbench/common/editor/sideBySideEditorInput.js';
import { IEditorGroupsService } from '../../../../src/vs/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../../src/vs/workbench/services/editor/common/editorService.js';
import {
    IPartVisibilityChangeEvent,
    IWorkbenchLayoutService,
    Parts
} from '../../../../src/vs/workbench/services/layout/browser/layoutService.js';
import { TestLayoutService, workbenchInstantiationService } from './workbenchTestServices.js';

suite('Workbench Context Keys', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    class RestoredLayoutService extends TestLayoutService {
        readonly emitter = disposables.add(new Emitter<IPartVisibilityChangeEvent>());
        override readonly onDidChangePartVisibility = this.emitter.event;
        editorHidden = false;
        override isVisible(part: Parts): boolean {
            return part === Parts.EDITOR_PART ? !this.editorHidden : true;
        }
    }

    const localFolder = toWorkspaceFolder(URI.file('/local'));
    const virtualFolder = toWorkspaceFolder(URI.parse('test-vfs://provider/virtual'));

    // The handler sets a global context key constant, so a window can construct it only once: a single test covers it.
    function create(layoutService: RestoredLayoutService) {
        const instantiationService = workbenchInstantiationService(undefined, disposables);
        const contextKeyService = disposables.add(new ContextKeyService(new TestConfigurationService()));
        const onDidChangeWorkspaceFolders = disposables.add(new Emitter<IWorkspaceFoldersChangeEvent>());
        const onDidChangeWorkbenchScope = disposables.add(new Emitter<URI | undefined>());
        let scope: URI | undefined = URI.file('/workspace');
        const onDidChangeWorkbenchMode = disposables.add(new Emitter<WorkbenchMode>());
        let mode = WorkbenchMode.Editor;
        const workspace = { folders: [localFolder, virtualFolder] };
        instantiationService.stub(IContextKeyService, contextKeyService);
        instantiationService.stub(IWorkspaceContextService, {
            getWorkspace: () => testIWorkspace({ id: 'test', folders: workspace.folders }),
            getWorkbenchState: () => WorkbenchState.WORKSPACE,
            onDidChangeWorkbenchState: Event.None,
            getWorkbenchScope: () => scope,
            onDidChangeWorkbenchScope: onDidChangeWorkbenchScope.event,
            getWorkbenchMode: () => mode,
            onDidChangeWorkbenchMode: onDidChangeWorkbenchMode.event,
            onDidChangeWorkspaceFolders: onDidChangeWorkspaceFolders.event
        });
        instantiationService.stub(IWorkbenchLayoutService, layoutService);
        instantiationService.stub(IEditorGroupsService, 'partOptions', { ...DEFAULT_EDITOR_PART_OPTIONS });
        disposables.add(instantiationService.createInstance(WorkbenchContextKeysHandler));
        const setFolders = (folders: typeof workspace.folders, event: IWorkspaceFoldersChangeEvent) => {
            workspace.folders = folders;
            onDidChangeWorkspaceFolders.fire(event);
        };
        const setScope = (value: URI | undefined) => {
            scope = value;
            onDidChangeWorkbenchScope.fire(value);
        };
        const setMode = (value: WorkbenchMode) => {
            mode = value;
            onDidChangeWorkbenchMode.fire(value);
        };
        return { contextKeyService, setFolders, setScope, setMode };
    }

    const maximizeActionShown = (contextKeyService: ContextKeyService) =>
        MenuRegistry.getMenuItems(MenuId.AuxiliaryBarTitle).some(
            (item) =>
                isIMenuItem(item) &&
                item.command.id === 'workbench.action.toggleMaximizedAuxiliaryBar' &&
                (!item.when || item.when.evaluate(contextKeyService.getContext(null)))
        );

    const snapshot = (contextKeyService: ContextKeyService) => ({
        mainEditorAreaVisible: contextKeyService.getContextKeyValue('mainEditorAreaVisible')
    });

    test('editor visibility follows layout restoration and virtual workspace keys follow folder changes', async () => {
        const layoutService = new RestoredLayoutService();
        let restored!: () => void;
        layoutService.whenRestored = new Promise<void>((resolve) => {
            restored = resolve;
        });
        layoutService.editorHidden = true;
        const { contextKeyService, setFolders, setScope, setMode } = create(layoutService);
        const scopes = [WorkbenchScopeContext.getValue(contextKeyService)];
        setScope(undefined);
        scopes.push(WorkbenchScopeContext.getValue(contextKeyService));
        setScope(URI.file('/workspace'));
        scopes.push(WorkbenchScopeContext.getValue(contextKeyService));
        assert.deepStrictEqual(scopes, ['workspace', 'all', 'workspace']);
        const modes = [WorkbenchModeContext.getValue(contextKeyService)];
        setMode(WorkbenchMode.Agents);
        modes.push(WorkbenchModeContext.getValue(contextKeyService));
        setMode(WorkbenchMode.Editor);
        modes.push(WorkbenchModeContext.getValue(contextKeyService));
        assert.deepStrictEqual(modes, ['editor', 'agents', 'editor']);
        const workspaceKeys = () => ({
            scheme: VirtualWorkspaceContext.getValue(contextKeyService),
            hasVirtualContent: WorkspaceHasVirtualContentContext.getValue(contextKeyService)
        });
        const mixed = workspaceKeys();
        const atConstruction = {
            ...snapshot(contextKeyService),
            maximizeActionShown: maximizeActionShown(contextKeyService)
        };

        layoutService.editorHidden = false;
        restored();
        await layoutService.whenRestored;
        await Promise.resolve();
        const restoredKeys = {
            ...snapshot(contextKeyService),
            maximizeActionShown: maximizeActionShown(contextKeyService)
        };
        const paletteEnabled = !!MenuRegistry.getCommand(
            'workbench.action.toggleEditorVisibility'
        )?.precondition?.evaluate(contextKeyService.getContext(null));

        layoutService.editorHidden = true;
        layoutService.emitter.fire({ partId: Parts.EDITOR_PART, visible: false });

        setFolders([localFolder], { added: [], removed: [virtualFolder], changed: [] });
        const local = workspaceKeys();
        setFolders([virtualFolder], { added: [virtualFolder], removed: [localFolder], changed: [] });

        assert.deepStrictEqual(
            { mixed, local, virtual: workspaceKeys() },
            {
                mixed: { scheme: '', hasVirtualContent: true },
                local: { scheme: '', hasVirtualContent: false },
                virtual: { scheme: 'test-vfs', hasVirtualContent: true }
            }
        );
        assert.deepStrictEqual(
            { atConstruction, restoredKeys, paletteEnabled, editorHidden: snapshot(contextKeyService) },
            {
                atConstruction: { mainEditorAreaVisible: false, maximizeActionShown: true },
                restoredKeys: { mainEditorAreaVisible: true, maximizeActionShown: true },
                paletteEnabled: true,
                editorHidden: { mainEditorAreaVisible: false }
            }
        );
    });

    test('the editor area toggle follows the layout', async () => {
        const calls: string[] = [];
        const layoutService = new (class extends TestLayoutService {
            override toggleMaximizedPanel(): void {
                calls.push('toggleMaximizedPanel');
            }
        })();
        const accessor = { get: () => layoutService } as unknown as ServicesAccessor;
        const run = (id: string) => CommandsRegistry.getCommand(id)!.handler(accessor);

        await run('workbench.action.toggleEditorVisibility');
        assert.deepStrictEqual(calls, ['toggleMaximizedPanel']);
    });

    test('canSwitchUntitledEditor distinguishes text-backed editors from binary custom editors', () => {
        const untitled = URI.from({ scheme: Schemas.untitled, path: 'Untitled-1' });
        const file = URI.file('/workspace/example.txt');
        class TestEditorInput extends EditorInput {
            constructor(
                override readonly resource: URI,
                private readonly id: string,
                private readonly caps: EditorInputCapabilities = EditorInputCapabilities.None
            ) {
                super();
            }

            override get typeId(): string {
                return 'test.editor';
            }
            override get editorId(): string {
                return this.id;
            }
            override get capabilities(): EditorInputCapabilities {
                return this.caps;
            }
        }
        const noModels = new (class extends mock<IModelService>() {
            override getModel(): ITextModel | null {
                return null;
            }
        })();
        const withModel = new (class extends mock<IModelService>() {
            override getModel(): ITextModel | null {
                return new (class extends mock<ITextModel>() {})();
            }
        })();
        const defaultUntitled = disposables.add(
            new TestEditorInput(untitled, DEFAULT_EDITOR_ASSOCIATION.id, EditorInputCapabilities.Untitled)
        );
        const textCustomUntitled = disposables.add(
            new TestEditorInput(
                untitled,
                'vscode.markdown.editor',
                EditorInputCapabilities.Untitled | EditorInputCapabilities.UsesTextModel
            )
        );
        const binaryCustomUntitled = disposables.add(
            new TestEditorInput(untitled, 'luna.editor', EditorInputCapabilities.Untitled)
        );
        const binaryCustomFile = disposables.add(new TestEditorInput(file, 'luna.editor'));
        const editorService = new (class extends mock<IEditorService>() {})();
        const splitDefaultUntitled = disposables.add(
            new SideBySideEditorInput(undefined, undefined, defaultUntitled, defaultUntitled, editorService)
        );
        const splitBinaryUntitled = disposables.add(
            new SideBySideEditorInput(undefined, undefined, binaryCustomUntitled, binaryCustomUntitled, editorService)
        );

        assert.deepStrictEqual(
            {
                defaultUntitled: canSwitchUntitledEditor(defaultUntitled, noModels),
                splitDefaultUntitled: canSwitchUntitledEditor(splitDefaultUntitled, withModel),
                splitBinaryUntitled: canSwitchUntitledEditor(splitBinaryUntitled, withModel),
                textCustomWithModel: canSwitchUntitledEditor(textCustomUntitled, withModel),
                textCustomWithoutModel: canSwitchUntitledEditor(textCustomUntitled, noModels),
                binaryCustomWithStaleModel: canSwitchUntitledEditor(binaryCustomUntitled, withModel),
                binaryCustomFile: canSwitchUntitledEditor(binaryCustomFile, noModels)
            },
            {
                defaultUntitled: true,
                splitDefaultUntitled: true,
                splitBinaryUntitled: false,
                textCustomWithModel: true,
                textCustomWithoutModel: false,
                binaryCustomWithStaleModel: false,
                binaryCustomFile: true
            }
        );
    });
});

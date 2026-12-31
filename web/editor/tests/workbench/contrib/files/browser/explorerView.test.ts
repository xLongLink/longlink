/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import * as dom from '@vswork/core/browser/dom.js';
import { ITreeNode } from '@vswork/ui/base/tree/tree.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { asPromise, DeferredPromise, timeout } from '@vswork/core/common/async.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { FuzzyScore } from '@vswork/core/common/filters.js';
import { DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';
import { joinPath } from '@vswork/core/common/resources.js';
import { hasKey } from '@vswork/core/common/types.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite, toResource } from '@vswork/core/tests/common/utils.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { IContextMenuMenuDelegate, IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { ILabelService } from '@vswork/platform/label/common/label.js';
import { WorkbenchCompressibleAsyncDataTree } from '@vswork/platform/list/browser/listService.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { TestClipboardService } from '@vswork/platform/tests/clipboard/common/testClipboardService.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { testIWorkspace, Workspace } from '@vswork/platform/tests/workspace/common/testWorkspace.js';
import { listInvalidItemForeground } from '@vswork/platform/theme/common/colorRegistry.js';
import { IWorkspaceFolderLocationService } from '@vswork/platform/workspace/common/folderLocations.js';
import {
    IWorkspace,
    IWorkspaceContextService,
    IWorkspaceFoldersChangeEvent,
    toWorkspaceFolder,
    WorkbenchMode,
    WorkbenchState
} from '@vswork/platform/workspace/common/workspace.js';

import { DEFAULT_LABELS_CONTAINER, IResourceLabel, ResourceLabels } from '../../../../../../src/vs/workbench/browser/labels.js';
import {
    IViewContainerModel,
    IViewDescriptorService,
    ViewContainer,
    ViewContainerLocation
} from '../../../../../../src/vs/workbench/common/views.js';
import { IExplorerService } from '../../../../../../src/vs/workbench/contrib/files/browser/files.js';
import {
    ExplorerDecorationsProvider,
    provideDecorations
} from '../../../../../../src/vs/workbench/contrib/files/browser/views/explorerDecorationsProvider.js';
import {
    ExplorerView,
    getContext,
    shouldPreserveWorkspaceNameCase
} from '../../../../../../src/vs/workbench/contrib/files/browser/views/explorerView.js';
import {
    CompressedNavigationController,
    ExplorerDataSource,
    ExplorerFindProvider,
    FileDragAndDrop,
    FilesFilter,
    FileSorter,
    FilesRenderer,
    ICompressedNavigationController
} from '../../../../../../src/vs/workbench/contrib/files/browser/views/explorerViewer.js';
import { ExplorerItem } from '../../../../../../src/vs/workbench/contrib/files/common/explorerModel.js';
import { IEditorResolverService } from '../../../../../../src/vs/workbench/services/editor/common/editorResolverService.js';
import { LabelService } from '../../../../../../src/vs/workbench/services/label/common/labelService.js';
import { TestEnvironmentService, workbenchInstantiationService } from '../../../browser/workbenchTestServices.js';
import {
    NullFilesConfigurationService,
    TestContextService,
    TestFileService
} from '../../../common/workbenchTestServices.js';
import '../../../../../../src/vs/workbench/contrib/files/browser/media/explorerviewlet.css';

class TestExplorerView extends ExplorerView {
    lastTreeInput: Promise<void> | undefined;

    renderForTesting(container: HTMLElement): void {
        this.renderBody(container);
    }

    renderHeaderForTesting(container: HTMLElement): void {
        this.renderHeader(container);
    }

    override setTreeInput(): Promise<void> {
        return (this.lastTreeInput = super.setTreeInput());
    }
}

class SwitchingContextService extends TestContextService {
    state: WorkbenchState | undefined;
    switchedWorkspace: IWorkspace | undefined;
    mode = WorkbenchMode.Editor;

    constructor(
        readonly stateChange: Emitter<WorkbenchState>,
        readonly foldersChange: Emitter<IWorkspaceFoldersChangeEvent>
    ) {
        super();
    }

    override get onDidChangeWorkbenchState(): Event<WorkbenchState> {
        return this.stateChange.event;
    }

    override get onDidChangeWorkspaceFolders(): Event<IWorkspaceFoldersChangeEvent> {
        return this.foldersChange.event;
    }

    readonly nameChange = new Emitter<void>();
    override get onDidChangeWorkspaceName(): Event<void> {
        return this.nameChange.event;
    }

    readonly modeChange = new Emitter<WorkbenchMode>();
    override readonly onDidChangeWorkbenchMode = this.modeChange.event;

    override getWorkbenchState(): WorkbenchState {
        return this.state ?? super.getWorkbenchState();
    }

    override getWorkspace(): IWorkspace {
        return this.switchedWorkspace ?? super.getWorkspace();
    }

    override getWorkbenchMode(): WorkbenchMode {
        return this.mode;
    }

    switchState(state: WorkbenchState, workspace?: IWorkspace, mode = WorkbenchMode.Editor): void {
        this.state = state;
        this.switchedWorkspace = workspace;
        this.mode = mode;
        this.stateChange.fire(state);
    }
}

suite('Files - ExplorerView', () => {
    const $ = dom.$;

    const ds = ensureNoDisposablesAreLeakedInTestSuite();

    const fileService = new TestFileService();
    const configService = new TestConfigurationService();

    function createStat(
        this: Mocha.Context,
        path: string,
        name: string,
        isFolder: boolean,
        hasChildren: boolean,
        size: number,
        mtime: number,
        isSymLink = false,
        isUnknown = false
    ): ExplorerItem {
        return new ExplorerItem(
            toResource.call(this, path),
            fileService,
            configService,
            NullFilesConfigurationService,
            undefined,
            isFolder,
            isSymLink,
            false,
            false,
            name,
            mtime,
            isUnknown
        );
    }

    test('explorer root aria label follows the presented label while switched', () => {
        const primary = URI.file('/work/project');
        const alternate = URI.file('/work/project-alt');
        let switched = true;
        const renderer = ds.add(
            new FilesRenderer(
                dom.$('div'),
                undefined!,
                undefined!,
                () => {},
                undefined!,
                configService,
                undefined!,
                {
                    getFolderLocationLabel: (folder: URI) =>
                        switched && folder.toString() === alternate.toString() ? 'Alternate · feature/x' : undefined
                } as unknown as ILabelService,
                { getWorkspace: () => ({ folders: [{ uri: alternate }] }) } as unknown as IWorkspaceContextService,
                undefined!
            )
        );
        const root = new ExplorerItem(
            alternate,
            fileService,
            configService,
            NullFilesConfigurationService,
            undefined,
            true,
            false,
            false,
            false,
            'project',
            0,
            false
        );
        const child = new ExplorerItem(
            URI.file('/work/project-alt/a'),
            fileService,
            configService,
            NullFilesConfigurationService,
            root,
            false,
            false,
            false,
            false,
            'a',
            0,
            false
        );
        const staleRoot = new ExplorerItem(
            primary,
            fileService,
            configService,
            NullFilesConfigurationService,
            undefined,
            true,
            false,
            false,
            false,
            'project',
            0,
            false
        );
        const switchedLabels = [
            renderer.getAriaLabel(root),
            renderer.getAriaLabel(child),
            renderer.getAriaLabel(staleRoot)
        ];
        switched = false;
        assert.deepStrictEqual(
            [switchedLabels, renderer.getAriaLabel(root)],
            [['project (Alternate · feature/x)', 'a', 'project'], 'project']
        );
    });

    test('explorer root labels and aria labels are the plain folder names at the primary location in single and multi-root workspaces', () => {
        const folders = [URI.file('/work/project'), URI.file('/work/other')];
        const renderer = ds.add(
            new FilesRenderer(
                dom.$('div'),
                undefined!,
                undefined!,
                () => {},
                undefined!,
                configService,
                undefined!,
                { getFolderLocationLabel: () => undefined } as unknown as ILabelService,
                {
                    getWorkspace: () => ({ folders: folders.map((uri) => ({ uri })) })
                } as unknown as IWorkspaceContextService,
                undefined!
            )
        );
        const roots = folders.map(
            (uri, index) =>
                new ExplorerItem(
                    uri,
                    fileService,
                    configService,
                    NullFilesConfigurationService,
                    undefined,
                    true,
                    false,
                    false,
                    false,
                    `name${index}`,
                    0,
                    false
                )
        );

        assert.deepStrictEqual(
            roots.map((root) => renderer.getAriaLabel(root)),
            ['name0', 'name1']
        );
    });

    test('renaming keeps masked and legacy file icons and a full-width input', async () => {
        const instantiationService = workbenchInstantiationService(undefined, ds);
        instantiationService.stub(IExplorerService, {
            getEditableData: () => ({ validationMessage: () => null, onFinish: async () => {} })
        });
        const labels = ds.add(instantiationService.createInstance(ResourceLabels, DEFAULT_LABELS_CONTAINER));
        const container = dom.append(document.body, $('.show-file-icons.explorer-folders-view'));
        ds.add(toDisposable(() => container.remove()));
        container.style.width = '300px';
        const stylesheet = dom.append(container, $('style'));
        stylesheet.textContent = '.show-file-icons .monaco-file-icon { --file-icon-display: inline-block; }';
        const renderer = ds.add(
            instantiationService.createInstance(FilesRenderer, container, labels, undefined!, () => {})
        );
        const templateDisposables = ds.add(new DisposableStore());
        const template = {
            templateDisposables,
            elementDisposables: templateDisposables.add(new DisposableStore()),
            label: templateDisposables.add(labels.create(container)),
            container,
            contribs: []
        };
        const parent = new ExplorerItem(
            URI.file('/project'),
            fileService,
            configService,
            NullFilesConfigurationService,
            undefined,
            true
        );
        const stat = new ExplorerItem(
            URI.file('/project/file.csv'),
            fileService,
            configService,
            NullFilesConfigurationService,
            parent,
            false,
            false,
            false,
            false,
            'file.csv'
        );
        const node = new (class extends mock<ITreeNode<ExplorerItem, FuzzyScore>>() {
            override readonly element = stat;
        })();
        renderer.renderElement(node, 0, template);
        const edited = container.querySelector<HTMLElement>('.explorer-item-edited')!;
        const icon = edited.querySelector<HTMLElement>('.monaco-file-icon')!;
        const label = edited.querySelector<HTMLElement>('.monaco-icon-label-container')!;
        const input = edited.querySelector<HTMLInputElement>('input')!;
        const snapshot = () => ({
            icon: mainWindow.getComputedStyle(icon).display,
            legacyIcon: mainWindow.getComputedStyle(edited, '::before').content,
            label: mainWindow.getComputedStyle(label).display,
            inputWidth: input.getBoundingClientRect().width > 250,
            extension: edited.classList.contains('svg-ext-file-icon')
        });
        const before = snapshot();
        input.value = 'file.svg';
        input.dispatchEvent(new mainWindow.Event('input', { bubbles: true }));
        const after = snapshot();
        stylesheet.textContent = '.show-file-icons .file-icon::before { content: "x"; }';
        const legacy = snapshot();
        stylesheet.textContent = '.show-file-icons .monaco-file-icon { --file-icon-display: inline-block; }';
        const restored = snapshot();
        assert.deepStrictEqual(
            [before, after, legacy, restored],
            [
                { icon: 'block', legacyIcon: 'none', label: 'none', inputWidth: true, extension: false },
                { icon: 'block', legacyIcon: 'none', label: 'none', inputWidth: true, extension: true },
                { icon: 'none', legacyIcon: '"x"', label: 'none', inputWidth: true, extension: true },
                { icon: 'block', legacyIcon: 'none', label: 'none', inputWidth: true, extension: true }
            ]
        );
        templateDisposables.dispose();
        await timeout(0);
    });

    test('getContext', function () {
        const d = new Date().getTime();
        const s1 = createStat.call(this, '/', '/', true, false, 8096, d);
        const s2 = createStat.call(this, '/path', 'path', true, false, 8096, d);
        const s3 = createStat.call(this, '/path/to', 'to', true, false, 8096, d);
        const s4 = createStat.call(this, '/path/to/stat', 'stat', false, false, 8096, d);
        const noNavigationController = { getCompressedNavigationController: (_stat: ExplorerItem) => undefined };

        assert.deepStrictEqual(getContext([s1], [s2, s3, s4], true, noNavigationController), [s2, s3, s4]);
        assert.deepStrictEqual(getContext([s1], [s1, s3, s4], true, noNavigationController), [s1, s3, s4]);
        assert.deepStrictEqual(getContext([s1], [s3, s1, s4], false, noNavigationController), [s1]);
        assert.deepStrictEqual(getContext([], [s3, s1, s4], false, noNavigationController), []);
        assert.deepStrictEqual(getContext([], [s3, s1, s4], true, noNavigationController), [s3, s1, s4]);
    });

    suite('context menu', () => {
        let view: TestExplorerView;
        let tree: WorkbenchCompressibleAsyncDataTree<ExplorerItem | ExplorerItem[], ExplorerItem, FuzzyScore>;
        let menu: IContextMenuMenuDelegate | undefined;
        let menuShown: Emitter<void>;
        let root: ExplorerItem;
        let folder: ExplorerItem;
        let first: ExplorerItem;
        let second: ExplorerItem;
        let target: ExplorerItem;
        let opened: ExplorerItem[];
        let controllers: Map<ExplorerItem, ICompressedNavigationController[]>;
        let refreshGate: DeferredPromise<void> | undefined;
        let contextService: SwitchingContextService;

        setup(async () => {
            const createItem = (path: string, isDirectory = false) =>
                new ExplorerItem(
                    URI.file(path),
                    fileService,
                    configService,
                    NullFilesConfigurationService,
                    undefined,
                    isDirectory
                );
            root = createItem('/workspace', true);
            folder = createItem('/workspace/folder', true);
            first = createItem('/workspace/folder/first.txt');
            second = createItem('/workspace/folder/second.txt');
            target = createItem('/workspace/target.txt');
            root.addChild(folder);
            root.addChild(target);
            folder.addChild(first);
            folder.addChild(second);
            menu = undefined;
            menuShown = ds.add(new Emitter<void>());
            opened = [];
            controllers = new Map();
            refreshGate = undefined;

            const instantiationService = workbenchInstantiationService(
                {
                    configurationService: () =>
                        new TestConfigurationService({ explorer: { autoReveal: false, compactFolders: false } })
                },
                ds
            );
            instantiationService.stub(IViewDescriptorService, {
                onDidChangeLocation: Event.None,
                getViewLocationById: () => ViewContainerLocation.Sidebar,
                getViewDescriptorById: () => null,
                getViewContainerByViewId: () =>
                    new (class extends mock<ViewContainer>() {
                        override id = 'testExplorerContainer';
                    })(),
                getViewContainerModel: () =>
                    new (class extends mock<IViewContainerModel>() {
                        override onDidChangeContainerInfo = Event.None;
                    })(),
                getDefaultContainerById: () => null
            });
            instantiationService.stub(IExplorerService, {
                roots: [root],
                registerView: () => {},
                findClosest: () => root,
                findClosestRoot: () => root,
                isEditable: () => false,
                getEditable: () => undefined
            });
            instantiationService.stub(IClipboardService, new TestClipboardService());
            instantiationService.stub(
                IWorkspaceFolderLocationService,
                new (class extends mock<IWorkspaceFolderLocationService>() {
                    override readonly onDidChangeLocation = Event.None;
                })()
            );
            instantiationService.stub(IContextMenuService, {
                showContextMenu: (delegate) => {
                    assert.ok(hasKey(delegate, { menuActionOptions: true }));
                    menu = delegate;
                    menuShown.fire();
                }
            });
            instantiationService.stub(IEditorResolverService, { getEditors: () => [] });
            instantiationService.stub(IOpenerService, {});
            contextService = new SwitchingContextService(
                ds.add(new Emitter<WorkbenchState>()),
                ds.add(new Emitter<IWorkspaceFoldersChangeEvent>())
            );
            instantiationService.stub(IWorkspaceContextService, contextService);
            instantiationService.stub(ILabelService, ds.add(instantiationService.createInstance(LabelService)));

            view = ds.add(
                instantiationService.createInstance(TestExplorerView, {
                    id: 'testExplorerContextMenu',
                    title: 'Explorer',
                    delegate: { willOpenElement: () => {}, didOpenElement: () => {} }
                })
            );

            const container = dom.append(document.body, $('.explorer-context-menu-test'));
            ds.add(toDisposable(() => container.remove()));
            tree = ds.add(
                instantiationService.createInstance(
                    WorkbenchCompressibleAsyncDataTree<ExplorerItem | ExplorerItem[], ExplorerItem, FuzzyScore>,
                    'ExplorerContextMenuTest',
                    container,
                    { getHeight: () => 20, getTemplateId: () => 'test' },
                    { isIncompressible: (item) => !item.isDirectory },
                    [
                        {
                            templateId: 'test',
                            renderTemplate: (container) => container,
                            renderElement: (node, _index, container: HTMLElement) => {
                                container.textContent = node.element.name;
                                container.dataset.resource = node.element.resource.toString();
                            },
                            renderCompressedElements: (node, _index, container: HTMLElement) => {
                                container.textContent = node.element.elements.map((item) => item.name).join('/');
                                container.dataset.resource = node.element.elements.at(-1)!.resource.toString();
                            },
                            disposeTemplate: () => {}
                        }
                    ],
                    {
                        hasChildren: (item) => Array.isArray(item) || item.children.size > 0,
                        getChildren: async (item) => {
                            await refreshGate?.p;
                            return Array.isArray(item) ? item : [...item.children.values()];
                        }
                    },
                    {
                        compressionEnabled: false,
                        collapseByDefault: () => false,
                        accessibilityProvider: {
                            getAriaLabel: (item) => item.name,
                            getWidgetAriaLabel: () => 'Explorer'
                        },
                        identityProvider: { getId: (item) => item.resource.toString() }
                    }
                )
            );
            tree.layout(300, 400);
            await tree.setInput(root);
            await tree.expand(folder);
            ds.add(
                tree.onDidOpen((e) => {
                    if (e.element) {
                        opened.push(e.element);
                    }
                })
            );

            instantiationService.stubInstance(
                WorkbenchCompressibleAsyncDataTree<ExplorerItem | ExplorerItem[], ExplorerItem, FuzzyScore>,
                tree
            );
            instantiationService.stubInstance(ResourceLabels, { dispose: () => {} });
            instantiationService.stubInstance(FilesFilter, { onDidChange: Event.None, dispose: () => {} });
            instantiationService.stubInstance(ExplorerFindProvider, { isShowingFilterResults: () => false });
            instantiationService.stubInstance(ExplorerDataSource, {});
            instantiationService.stubInstance(FileSorter, {});
            instantiationService.stubInstance(FileDragAndDrop, {});
            instantiationService.stubInstance(FilesRenderer, {
                getCompressedNavigationController: (item) => controllers.get(item),
                dispose: () => {}
            });
            view.renderForTesting(container);
        });

        test('shows the roots or the single folder when only the workbench state changes, as when a window shows another workspace of the same folder', async () => {
            view.setVisible(true);
            contextService.state = WorkbenchState.FOLDER;
            await view.setTreeInput();
            const inputs = () => {
                const input = tree.getInput();
                return Array.isArray(input) ? input.map((item) => item.resource.path) : input?.resource.path;
            };
            const folderWindow = inputs();
            contextService.switchState(WorkbenchState.WORKSPACE);
            await view.lastTreeInput;
            const inMode = inputs();
            contextService.switchState(WorkbenchState.FOLDER);
            await view.lastTreeInput;
            assert.deepStrictEqual(
                { folderWindow, inMode, afterLeaving: inputs() },
                { folderWindow: '/workspace', inMode: ['/workspace'], afterLeaving: '/workspace' }
            );
        });

        test('shows the folder name in the header after leaving the mode with the same folder, also when only the workbench state changes', () => {
            const header = dom.append(document.body, $('.explorer-header-test'));
            ds.add(toDisposable(() => header.remove()));
            const folderWorkspace = new Workspace('folder', [toWorkspaceFolder(URI.file('/workspace'))]);
            const agentsWorkspace = new Workspace(
                'agents',
                [toWorkspaceFolder(URI.file('/workspace'))],
                URI.file('/agents/agents.code-workspace')
            );
            contextService.switchState(WorkbenchState.FOLDER, folderWorkspace);
            view.renderHeaderForTesting(header);
            const title = () => header.querySelector('.title')?.textContent;
            const folderWindow = title();
            contextService.switchState(WorkbenchState.WORKSPACE, agentsWorkspace);
            const inMode = title();
            contextService.switchState(WorkbenchState.FOLDER, folderWorkspace);
            assert.deepStrictEqual(
                { folderWindow, inMode, afterLeaving: title() },
                { folderWindow: 'workspace', inMode: 'agents (Workspace)', afterLeaving: 'workspace' }
            );
        });

        test('waits for a newly queued tree refresh before selecting a folder', async () => {
            view.setVisible(true);
            await view.setTreeInput();
            tree.setFocus([target]);
            tree.setSelection([target]);
            refreshGate = new DeferredPromise<void>();
            const refresh = view.setTreeInput();
            let selected = false;
            const selection = view.selectResource(folder.resource, 'force').then(() => {
                selected = true;
            });
            await timeout(0);
            const selectedBeforeRefresh = selected;
            await refreshGate.complete();
            await Promise.all([refresh, selection]);
            assert.deepStrictEqual(
                {
                    selectedBeforeRefresh,
                    focus: tree.getFocus().map((item) => item.resource),
                    selection: tree.getSelection().map((item) => item.resource)
                },
                { selectedBeforeRefresh: false, focus: [folder.resource], selection: [folder.resource] }
            );
        });

        test('preserves folder selection after reopening a hidden Explorer', async () => {
            view.setVisible(true);
            await view.setTreeInput();
            tree.setFocus([target]);
            tree.setSelection([target]);
            view.setVisible(false);
            refreshGate = new DeferredPromise<void>();
            view.setVisible(true);
            let selected = false;
            const selection = view.selectResource(folder.resource, 'force').then(() => {
                selected = true;
            });
            await timeout(0);
            const selectedBeforeRefresh = selected;
            await refreshGate.complete();
            await selection;
            assert.deepStrictEqual(
                {
                    selectedBeforeRefresh,
                    focus: tree.getFocus().map((item) => item.resource),
                    selection: tree.getSelection().map((item) => item.resource)
                },
                { selectedBeforeRefresh: false, focus: [folder.resource], selection: [folder.resource] }
            );
        });

        function getContextMenuTarget(item: ExplorerItem | null): HTMLElement {
            if (!item) {
                return tree.getHTMLElement();
            }

            const element = Array.from(tree.getHTMLElement().querySelectorAll<HTMLElement>('[data-resource]')).find(
                (element) => element.dataset.resource === item.resource.toString()
            );
            assert.ok(element);
            return element;
        }

        async function showContextMenu(
            item: ExplorerItem | null,
            browserEvent: UIEvent = new MouseEvent('contextmenu', { button: 2, bubbles: true })
        ): Promise<void> {
            tree.setFocus(item ? [item] : []);
            const shown = Event.toPromise(menuShown.event);
            getContextMenuTarget(item).dispatchEvent(browserEvent);
            await shown;
        }

        async function showKeyboardContextMenu(item: ExplorerItem): Promise<void> {
            const event = new KeyboardEvent('keyup', { key: 'F10', shiftKey: true, bubbles: true });
            // StandardKeyboardEvent reads the legacy keyCode, which some browsers ignore in KeyboardEventInit.
            Object.defineProperty(event, 'keyCode', { get: () => 121 });
            await showContextMenu(item, event);
        }

        function assertContext(expected: ExplorerItem[], clicked: ExplorerItem): void {
            assert.deepStrictEqual(
                {
                    selection: tree.getSelection().map((item) => item.resource),
                    commandTargets: view.getContext(true).map((item) => item.resource),
                    menuTarget: menu?.menuActionOptions?.arg,
                    menuSelection: menu?.getActionsContext?.(),
                    opened: opened.map((item) => item.resource)
                },
                {
                    selection: expected.map((item) => item.resource),
                    commandTargets: expected.map((item) => item.resource),
                    menuTarget: clicked.resource,
                    menuSelection: expected.map((item) => item.resource),
                    opened: []
                }
            );
        }

        for (const selectionSize of [0, 1, 2]) {
            test(`selects an unselected item with ${selectionSize} previously selected items`, async () => {
                tree.setSelection([first, second].slice(0, selectionSize));

                await showContextMenu(target);

                assertContext([target], target);
            });
        }

        for (const selectionSize of [1, 2]) {
            test(`preserves ${selectionSize} selected items when the target belongs to the selection`, async () => {
                const selection = [first, second].slice(0, selectionSize);
                tree.setSelection(selection);

                await showContextMenu(first);

                assertContext(selection, first);
            });
        }

        test('replaces a selection hidden in a collapsed folder', async () => {
            tree.setSelection([first, second]);
            tree.collapse(folder);
            assert.deepStrictEqual(tree.getSelection(), [first, second]);

            await showContextMenu(target);

            assertContext([target], target);
        });

        test('keeps the compressed-folder navigation target when replacing the selection', async () => {
            const parent = new ExplorerItem(
                URI.file('/workspace/compact'),
                fileService,
                configService,
                NullFilesConfigurationService,
                root,
                true
            );
            const child = new ExplorerItem(
                URI.file('/workspace/compact/child'),
                fileService,
                configService,
                NullFilesConfigurationService,
                parent,
                true
            );
            root.addChild(parent);
            parent.addChild(child);
            tree.updateOptions({ compressionEnabled: true });
            await tree.updateChildren(root);
            const controller = new (class extends mock<ICompressedNavigationController>() {
                override readonly current = parent;
                override readonly items = [parent, child];
                override readonly index = 0;
                override readonly count = 2;
            })();
            controllers.set(parent, [controller]);
            controllers.set(child, [controller]);
            tree.setSelection([first, second]);

            await showContextMenu(child);

            assert.deepStrictEqual(
                {
                    selection: tree.getSelection(),
                    commandTargets: view.getContext(true),
                    menuTarget: menu?.menuActionOptions?.arg
                },
                { selection: [child], commandTargets: [parent], menuTarget: parent.resource }
            );
        });

        test('selects the keyboard context-menu target without opening it', async () => {
            tree.setSelection([first, second]);

            await showKeyboardContextMenu(target);

            assertContext([target], target);
        });

        test('preserves multi-selection for a keyboard context menu on a selected item', async () => {
            tree.setSelection([first, second]);

            await showKeyboardContextMenu(first);

            assertContext([first, second], first);
        });

        test('preserves the selection when cancelling the context menu', async () => {
            tree.setSelection([first, second]);

            await showContextMenu(first);
            menu?.onHide?.(true);

            assertContext([first, second], first);
        });

        test('keeps the newly selected target when cancelling the context menu', async () => {
            tree.setSelection([first, second]);

            await showContextMenu(target);
            menu?.onHide?.(true);

            assertContext([target], target);
        });

        test('leaves the selection unchanged for an editable input', () => {
            tree.setSelection([first, second]);

            const input = dom.append(getContextMenuTarget(target), $('input'));
            input.dispatchEvent(new MouseEvent('contextmenu', { button: 2, bubbles: true }));

            assert.deepStrictEqual(
                { selection: tree.getSelection(), menu },
                { selection: [first, second], menu: undefined }
            );
        });

        test('preserves the background context menu', async () => {
            tree.setSelection([first, second]);

            await showContextMenu(null);

            assert.deepStrictEqual(
                {
                    selection: tree.getSelection(),
                    menuTarget: menu?.menuActionOptions?.arg,
                    menuSelection: menu?.getActionsContext?.()
                },
                { selection: [first, second], menuTarget: root.resource, menuSelection: [] }
            );
        });

        test('keeps bulk keyboard commands on the selection after deselecting the focused item', () => {
            tree.setSelection([first, second, target]);
            tree.setFocus([target]);
            tree.setSelection([first, second]);

            assert.deepStrictEqual(view.getContext(true), [first, second]);
        });
    });

    test('missing explorer items reject asynchronously during label rendering', async () => {
        const provider = ds.add(
            new ExplorerDecorationsProvider(
                upcastPartial<IExplorerService>({ findClosest: () => null }),
                new TestContextService()
            )
        );
        await assert.rejects(provider.provideDecorations(URI.file('/missing')), /ExplorerItem not found/);
    });

    test('decoration provider', function () {
        const d = new Date().getTime();
        const s1 = createStat.call(this, '/path', 'path', true, false, 8096, d);
        s1.error = new Error('A test error');
        const s2 = createStat.call(this, '/path/to', 'to', true, false, 8096, d, true);
        const s3 = createStat.call(this, '/path/to/stat', 'stat', false, false, 8096, d);
        assert.strictEqual(provideDecorations(s3), undefined);
        assert.deepStrictEqual(provideDecorations(s2), { tooltip: 'Symbolic Link', letter: '\u2937' });
        assert.deepStrictEqual(provideDecorations(s1), {
            tooltip: 'Unable to resolve workspace folder (A test error)',
            letter: '!',
            color: listInvalidItemForeground
        });

        const unknown = createStat.call(this, '/path/to/stat', 'stat', false, false, 8096, d, false, true);
        assert.deepStrictEqual(provideDecorations(unknown), { tooltip: 'Unknown File Type', letter: '?' });
    });

    test('preserves workspace name case only for user named workspaces', function () {
        return asPromise(() => {
            const untitledWorkspacesHome = TestEnvironmentService.untitledWorkspacesHome;
            function workspace(configuration: URI | null): IWorkspace {
                return testIWorkspace({ id: 'test', folders: [], configuration });
            }

            assert.deepStrictEqual(
                {
                    empty: shouldPreserveWorkspaceNameCase(
                        WorkbenchState.EMPTY,
                        workspace(null),
                        TestEnvironmentService
                    ),
                    folder: shouldPreserveWorkspaceNameCase(
                        WorkbenchState.FOLDER,
                        workspace(null),
                        TestEnvironmentService
                    ),
                    untitled: shouldPreserveWorkspaceNameCase(
                        WorkbenchState.WORKSPACE,
                        workspace(joinPath(untitledWorkspacesHome, '1234', 'workspace.json')),
                        TestEnvironmentService
                    ),
                    untitledDifferentCase: shouldPreserveWorkspaceNameCase(
                        WorkbenchState.WORKSPACE,
                        workspace(
                            joinPath(
                                untitledWorkspacesHome.with({ path: untitledWorkspacesHome.path.toUpperCase() }),
                                '1234',
                                'workspace.json'
                            )
                        ),
                        TestEnvironmentService
                    ),
                    named: shouldPreserveWorkspaceNameCase(
                        WorkbenchState.WORKSPACE,
                        workspace(URI.file('/some/path/myWorkspace.code-workspace')),
                        TestEnvironmentService
                    )
                },
                { empty: false, folder: true, untitled: false, untitledDifferentCase: false, named: true }
            );
        });
    });

    test('compressed navigation controller', function () {
        const container = $('.file');
        const label = $('.label');
        const labelName1 = $('.label-name');
        const labelName2 = $('.label-name');
        const labelName3 = $('.label-name');
        const d = new Date().getTime();
        const s1 = createStat.call(this, '/path', 'path', true, false, 8096, d);
        const s2 = createStat.call(this, '/path/to', 'to', true, false, 8096, d);
        const s3 = createStat.call(this, '/path/to/stat', 'stat', false, false, 8096, d);

        dom.append(container, label);
        dom.append(label, labelName1);
        dom.append(label, labelName2);
        dom.append(label, labelName3);
        const emitter = new Emitter<void>();

        const navigationController = new CompressedNavigationController(
            'id',
            [s1, s2, s3],
            {
                container,
                templateDisposables: ds.add(new DisposableStore()),
                elementDisposables: ds.add(new DisposableStore()),
                contribs: [],
                label: upcastPartial<IResourceLabel>({ element: label, onDidRender: emitter.event })
            },
            1,
            false
        );

        ds.add(navigationController);

        assert.strictEqual(navigationController.count, 3);
        assert.strictEqual(navigationController.index, 2);
        assert.strictEqual(navigationController.current, s3);
        navigationController.next();
        assert.strictEqual(navigationController.current, s3);
        navigationController.previous();
        assert.strictEqual(navigationController.current, s2);
        navigationController.previous();
        assert.strictEqual(navigationController.current, s1);
        navigationController.previous();
        assert.strictEqual(navigationController.current, s1);
        navigationController.last();
        assert.strictEqual(navigationController.current, s3);
        navigationController.first();
        assert.strictEqual(navigationController.current, s1);
        navigationController.setIndex(1);
        assert.strictEqual(navigationController.current, s2);
        navigationController.setIndex(44);
        assert.strictEqual(navigationController.current, s2);
    });
});

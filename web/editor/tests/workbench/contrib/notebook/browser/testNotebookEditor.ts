/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DOM from '@vswork/core/browser/dom.js';
import { IListRenderer, IListVirtualDelegate } from '@vswork/ui/base/list/list.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { asPromise } from '@vswork/core/common/async.js';
import { VSBuffer } from '@vswork/core/common/buffer.js';
import { NotImplementedError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { ResourceMap } from '@vswork/core/common/map.js';
import { Mimes } from '@vswork/core/common/mime.js';
import { URI } from '@vswork/core/common/uri.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { runWithFakedTimers } from '@vswork/core/tests/common/timeTravelScheduler.js';
import { ICodeEditorService } from '@vswork/editor/browser/services/codeEditorService.js';
import { EditorFontLigatures, EditorFontVariations } from '@vswork/editor/common/config/editorOptions.js';
import { FontInfo } from '@vswork/editor/common/config/fontInfo.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { ILanguageConfigurationService } from '@vswork/editor/common/languages/languageConfigurationRegistry.js';
import { DefaultEndOfLine } from '@vswork/editor/common/model.js';
import { LanguageService } from '@vswork/editor/common/services/languageService.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ModelService } from '@vswork/editor/common/services/modelService.js';
import { ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import { ITextResourcePropertiesService } from '@vswork/editor/common/services/textResourceConfiguration.js';
import { TestCodeEditorService } from '@vswork/editor/tests/browser/editorTestServices.js';
import { TestLanguageConfigurationService } from '@vswork/editor/tests/common/modes/testLanguageConfigurationService.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ContextKeyService } from '@vswork/platform/contextkey/browser/contextKeyService.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { ILayoutService } from '@vswork/platform/layout/browser/layoutService.js';
import { IListService, ListService } from '@vswork/platform/list/browser/listService.js';
import { ILogService, NullLogService } from '@vswork/platform/log/common/log.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { TestClipboardService } from '@vswork/platform/tests/clipboard/common/testClipboardService.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { MockKeybindingService } from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';
import { TestThemeService } from '@vswork/platform/tests/theme/common/testThemeService.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import { IUndoRedoService } from '@vswork/platform/undoRedo/common/undoRedo.js';
import { UndoRedoService } from '@vswork/platform/undoRedo/common/undoRedoService.js';
import { IWorkspaceTrustRequestService } from '@vswork/platform/workspace/common/workspaceTrust.js';

import { EditorInput } from '../../../../../../src/vs/workbench/common/editor/editorInput.js';
import { EditorModel } from '../../../../../../src/vs/workbench/common/editor/editorModel.js';
import {
    CellFindMatchWithIndex,
    CellFocusMode,
    IActiveNotebookEditorDelegate,
    IBaseCellEditorOptions,
    ICellViewModel,
    INotebookEditorDelegate
} from '../../../../../../src/vs/workbench/contrib/notebook/browser/notebookBrowser.js';
import { NotebookOptions } from '../../../../../../src/vs/workbench/contrib/notebook/browser/notebookOptions.js';
import {
    NotebookCellStateChangedEvent,
    NotebookLayoutInfo
} from '../../../../../../src/vs/workbench/contrib/notebook/browser/notebookViewEvents.js';
import { NotebookCellStatusBarService } from '../../../../../../src/vs/workbench/contrib/notebook/browser/services/notebookCellStatusBarServiceImpl.js';
import {
    ListViewInfoAccessor,
    NotebookCellList
} from '../../../../../../src/vs/workbench/contrib/notebook/browser/view/notebookCellList.js';
import { BaseCellRenderTemplate } from '../../../../../../src/vs/workbench/contrib/notebook/browser/view/notebookRenderingCommon.js';
import { NotebookEventDispatcher } from '../../../../../../src/vs/workbench/contrib/notebook/browser/viewModel/eventDispatcher.js';
import {
    INotebookCellOutlineDataSourceFactory,
    NotebookCellOutlineDataSourceFactory
} from '../../../../../../src/vs/workbench/contrib/notebook/browser/viewModel/notebookOutlineDataSourceFactory.js';
import {
    INotebookOutlineEntryFactory,
    NotebookOutlineEntryFactory
} from '../../../../../../src/vs/workbench/contrib/notebook/browser/viewModel/notebookOutlineEntryFactory.js';
import {
    CellViewModel,
    NotebookViewModel
} from '../../../../../../src/vs/workbench/contrib/notebook/browser/viewModel/notebookViewModelImpl.js';
import { ViewContext } from '../../../../../../src/vs/workbench/contrib/notebook/browser/viewModel/viewContext.js';
import { NotebookCellTextModel } from '../../../../../../src/vs/workbench/contrib/notebook/common/model/notebookCellTextModel.js';
import { NotebookTextModel } from '../../../../../../src/vs/workbench/contrib/notebook/common/model/notebookTextModel.js';
import { INotebookCellStatusBarService } from '../../../../../../src/vs/workbench/contrib/notebook/common/notebookCellStatusBarService.js';
import {
    CellKind,
    CellUri,
    ICellDto2,
    INotebookDiffEditorModel,
    INotebookEditorModel,
    INotebookFindOptions,
    IOutputDto,
    IResolvedNotebookEditorModel,
    NotebookCellExecutionState,
    NotebookCellMetadata,
    SelectionStateType
} from '../../../../../../src/vs/workbench/contrib/notebook/common/notebookCommon.js';
import {
    ICellExecuteUpdate,
    ICellExecutionComplete,
    ICellExecutionStateChangedEvent,
    IExecutionStateChangedEvent,
    INotebookCellExecution,
    INotebookExecution,
    INotebookExecutionStateService,
    INotebookFailStateChangedEvent
} from '../../../../../../src/vs/workbench/contrib/notebook/common/notebookExecutionStateService.js';
import { INotebookLoggingService } from '../../../../../../src/vs/workbench/contrib/notebook/common/notebookLoggingService.js';
import { ICellRange } from '../../../../../../src/vs/workbench/contrib/notebook/common/notebookRange.js';
import { ILanguageDetectionService } from '../../../../../../src/vs/workbench/services/languageDetection/common/languageDetectionWorkerService.js';
import { IOutlineService } from '../../../../../../src/vs/workbench/services/outline/browser/outline.js';
import { TextModelResolverService } from '../../../../../../src/vs/workbench/services/textmodelResolver/common/textModelResolverService.js';
import { IWorkingCopySaveEvent } from '../../../../../../src/vs/workbench/services/workingCopy/common/workingCopy.js';
import { TestLayoutService } from '../../../browser/workbenchTestServices.js';
import {
    TestStorageService,
    TestTextResourcePropertiesService,
    TestWorkspaceTrustRequestService
} from '../../../common/workbenchTestServices.js';

class NullNotebookLoggingService implements INotebookLoggingService {
    _serviceBrand: undefined;
    info(_category: string, _output: string): void {}
    warn(_category: string, _output: string): void {}
    error(_category: string, _output: string): void {}
    debug(_category: string, _output: string): void {}
    trace(_category: string, _message: string): void {}
}

export class TestCell extends NotebookCellTextModel {
    constructor(
        public viewType: string,
        handle: number,
        public source: string,
        language: string,
        cellKind: CellKind,
        outputs: IOutputDto[],
        languageService: ILanguageService
    ) {
        super(
            CellUri.generate(URI.parse('test:///fake/notebook'), handle),
            handle,
            {
                source,
                language,
                mime: Mimes.text,
                cellKind,
                outputs,
                metadata: undefined,
                internalMetadata: undefined,
                collapseState: undefined
            },
            {
                transientCellMetadata: {},
                transientDocumentMetadata: {},
                transientOutputs: false,
                cellContentMetadata: {}
            },
            languageService,
            DefaultEndOfLine.LF,
            undefined, // defaultCollapseConfig
            undefined, // languageDetectionService
            new NullNotebookLoggingService()
        );
    }
}

export class NotebookEditorTestModel extends EditorModel implements INotebookEditorModel {
    private _dirty = false;

    protected readonly _onDidSave = this._register(new Emitter<IWorkingCopySaveEvent>());
    readonly onDidSave = this._onDidSave.event;

    protected readonly _onDidChangeDirty = this._register(new Emitter<void>());
    readonly onDidChangeDirty = this._onDidChangeDirty.event;

    readonly onDidChangeOrphaned = Event.None;
    readonly onDidChangeReadonly = Event.None;
    readonly onDidRevertUntitled = Event.None;

    private readonly _onDidChangeContent = this._register(new Emitter<void>());
    readonly onDidChangeContent: Event<void> = this._onDidChangeContent.event;

    get viewType() {
        return this._notebook.viewType;
    }

    get resource() {
        return this._notebook.uri;
    }

    get notebook(): NotebookTextModel {
        return this._notebook;
    }

    constructor(private _notebook: NotebookTextModel) {
        super();

        if (_notebook && _notebook.onDidChangeContent) {
            this._register(
                _notebook.onDidChangeContent(() => {
                    this._dirty = true;
                    this._onDidChangeDirty.fire();
                    this._onDidChangeContent.fire();
                })
            );
        }
    }

    isReadonly(): boolean {
        return false;
    }

    isOrphaned(): boolean {
        return false;
    }

    hasAssociatedFilePath(): boolean {
        return false;
    }

    isDirty() {
        return this._dirty;
    }

    get hasErrorState() {
        return false;
    }

    isModified(): boolean {
        return this._dirty;
    }

    getNotebook(): NotebookTextModel {
        return this._notebook;
    }

    load(): Promise<IResolvedNotebookEditorModel> {
        return asPromise(() => {
            return this;
        });
    }

    save(): Promise<boolean> {
        return asPromise(() => {
            if (this._notebook) {
                this._dirty = false;
                this._onDidChangeDirty.fire();
                this._onDidSave.fire({});
                // todo, flush all states
                return true;
            }

            return false;
        });
    }

    saveAs(): Promise<EditorInput | undefined> {
        throw new NotImplementedError();
    }

    revert(): Promise<void> {
        throw new NotImplementedError();
    }
}

export function setupInstantiationService(disposables: Pick<DisposableStore, 'add'>) {
    const instantiationService = disposables.add(new TestInstantiationService());
    const testThemeService = new TestThemeService();
    instantiationService.stub(ILanguageService, disposables.add(new LanguageService()));
    instantiationService.stub(IUndoRedoService, instantiationService.createInstance(UndoRedoService));
    instantiationService.stub(IConfigurationService, new TestConfigurationService());
    instantiationService.stub(IThemeService, testThemeService);
    instantiationService.stub(ILanguageConfigurationService, disposables.add(new TestLanguageConfigurationService()));
    instantiationService.stub(
        ITextResourcePropertiesService,
        instantiationService.createInstance(TestTextResourcePropertiesService)
    );
    instantiationService.stub(IModelService, disposables.add(instantiationService.createInstance(ModelService)));
    instantiationService.stub(
        ITextModelService,
        <ITextModelService>disposables.add(instantiationService.createInstance(TextModelResolverService))
    );
    instantiationService.stub(
        IContextKeyService,
        disposables.add(instantiationService.createInstance(ContextKeyService))
    );
    instantiationService.stub(IListService, disposables.add(instantiationService.createInstance(ListService)));
    instantiationService.stub(ILayoutService, new TestLayoutService());
    instantiationService.stub(ILogService, new NullLogService());
    instantiationService.stub(IClipboardService, TestClipboardService);
    instantiationService.stub(IStorageService, disposables.add(new TestStorageService()));
    instantiationService.stub(
        IWorkspaceTrustRequestService,
        disposables.add(new TestWorkspaceTrustRequestService(true))
    );
    instantiationService.stub(INotebookExecutionStateService, new TestNotebookExecutionStateService());
    instantiationService.stub(IKeybindingService, new MockKeybindingService());
    instantiationService.stub(INotebookCellStatusBarService, disposables.add(new NotebookCellStatusBarService()));
    instantiationService.stub(ICodeEditorService, disposables.add(new TestCodeEditorService(testThemeService)));
    instantiationService.stub(
        IOutlineService,
        new (class extends mock<IOutlineService>() {
            override registerOutlineCreator() {
                return { dispose() {} };
            }
        })()
    );
    instantiationService.stub(
        INotebookCellOutlineDataSourceFactory,
        instantiationService.createInstance(NotebookCellOutlineDataSourceFactory)
    );
    instantiationService.stub(
        INotebookOutlineEntryFactory,
        instantiationService.createInstance(NotebookOutlineEntryFactory)
    );
    instantiationService.stub(INotebookLoggingService, new NullNotebookLoggingService());

    instantiationService.stub(
        ILanguageDetectionService,
        new (class MockLanguageDetectionService implements ILanguageDetectionService {
            _serviceBrand: undefined;
            isEnabledForLanguage(_languageId: string): boolean {
                return false;
            }
            detectLanguage(_resource: URI, _supportedLangs?: string[]): Promise<string | undefined> {
                return Promise.resolve(undefined);
            }
        })()
    );

    return instantiationService;
}

function _createTestNotebookEditor(
    instantiationService: TestInstantiationService,
    disposables: DisposableStore,
    cells: MockNotebookCell[]
): { editor: IActiveNotebookEditorDelegate; viewModel: NotebookViewModel } {
    const viewType = 'notebook';
    const notebook = disposables.add(
        instantiationService.createInstance(
            NotebookTextModel,
            viewType,
            URI.parse('test://test'),
            cells.map((cell): ICellDto2 => {
                return {
                    source: cell[0],
                    mime: undefined,
                    language: cell[1],
                    cellKind: cell[2],
                    outputs: cell[3] ?? [],
                    metadata: cell[4]
                };
            }),
            {},
            {
                transientCellMetadata: {},
                transientDocumentMetadata: {},
                cellContentMetadata: {},
                transientOutputs: false
            }
        )
    );

    const model = disposables.add(new NotebookEditorTestModel(notebook));
    const notebookOptions = disposables.add(
        new NotebookOptions(
            mainWindow,
            false,
            undefined,
            instantiationService.get(IConfigurationService),
            instantiationService.get(INotebookExecutionStateService),
            instantiationService.get(ICodeEditorService)
        )
    );
    const baseCellEditorOptions = new (class extends mock<IBaseCellEditorOptions>() {})();
    const viewContext = new ViewContext(
        notebookOptions,
        disposables.add(new NotebookEventDispatcher()),
        () => baseCellEditorOptions
    );
    const viewModel: NotebookViewModel = disposables.add(
        instantiationService.createInstance(NotebookViewModel, viewType, model.notebook, viewContext, null, {
            isReadOnly: false
        })
    );

    const cellList = disposables.add(createNotebookCellList(instantiationService, disposables, viewContext));
    cellList.attachViewModel(viewModel);
    const listViewInfoAccessor = disposables.add(new ListViewInfoAccessor(cellList));

    let visibleRanges: ICellRange[] = [{ start: 0, end: 100 }];

    const id = generateUuid();
    const notebookEditor: IActiveNotebookEditorDelegate = new (class extends mock<IActiveNotebookEditorDelegate>() {
        override dispose() {
            viewModel.dispose();
        }
        override notebookOptions = notebookOptions;
        override onDidChangeModel: Event<NotebookTextModel | undefined> = new Emitter<NotebookTextModel | undefined>()
            .event;
        override onDidChangeCellState: Event<NotebookCellStateChangedEvent> =
            new Emitter<NotebookCellStateChangedEvent>().event;
        override getViewModel(): NotebookViewModel {
            return viewModel;
        }
        override textModel = viewModel.notebookDocument;
        override hasModel(): this is IActiveNotebookEditorDelegate {
            return !!viewModel;
        }
        override getLength() {
            return viewModel.length;
        }
        override getFocus() {
            return viewModel.getFocus();
        }
        override getSelections() {
            return viewModel.getSelections();
        }
        override setFocus(focus: ICellRange) {
            viewModel.updateSelectionsState({
                kind: SelectionStateType.Index,
                focus: focus,
                selections: viewModel.getSelections()
            });
        }
        override setSelections(selections: ICellRange[]) {
            viewModel.updateSelectionsState({
                kind: SelectionStateType.Index,
                focus: viewModel.getFocus(),
                selections: selections
            });
        }
        override getViewIndexByModelIndex(index: number) {
            return listViewInfoAccessor.getViewIndex(viewModel.viewCells[index]);
        }
        override getCellRangeFromViewRange(startIndex: number, endIndex: number) {
            return listViewInfoAccessor.getCellRangeFromViewRange(startIndex, endIndex);
        }
        override revealCellRangeInView() {}
        override async revealInView() {}
        override setHiddenAreas(_ranges: ICellRange[]): boolean {
            return cellList.setHiddenAreas(_ranges, true);
        }
        override getActiveCell() {
            const elements = cellList.getFocusedElements();

            if (elements && elements.length) {
                return elements[0];
            }

            return undefined;
        }
        override hasOutputTextSelection() {
            return false;
        }
        override changeModelDecorations() {
            return null;
        }
        override focusElement() {}
        override setCellEditorSelection() {}
        override async revealRangeInCenterIfOutsideViewportAsync() {}
        override async layoutNotebookCell() {}
        override async createOutput() {}
        override async removeInset() {}
        override focusNotebookCell(cell: ICellViewModel, focusItem: 'editor' | 'container' | 'output') {
            return asPromise(() => {
                cell.focusMode =
                    focusItem === 'editor'
                        ? CellFocusMode.Editor
                        : focusItem === 'output'
                          ? CellFocusMode.Output
                          : CellFocusMode.Container;
            });
        }
        override cellAt(index: number) {
            return viewModel.cellAt(index)!;
        }
        override getCellIndex(cell: ICellViewModel) {
            return viewModel.getCellIndex(cell);
        }
        override getCellsInRange(range?: ICellRange) {
            return viewModel.getCellsInRange(range);
        }
        override getCellByHandle(handle: number) {
            return viewModel.getCellByHandle(handle);
        }
        override getNextVisibleCellIndex(index: number) {
            return viewModel.getNextVisibleCellIndex(index);
        }
        getControl() {
            return this;
        }
        override get onDidChangeSelection() {
            return Event.signal(viewModel.onDidChangeSelection);
        }
        override get onDidChangeOptions() {
            return viewModel.onDidChangeOptions;
        }
        override get onDidChangeViewCells() {
            return viewModel.onDidChangeViewCells;
        }
        override find(query: string, options: INotebookFindOptions): Promise<CellFindMatchWithIndex[]> {
            return asPromise(() => {
                const findMatches = viewModel.find(query, options).filter((match) => match.length > 0);
                return findMatches;
            });
        }
        override deltaCellDecorations() {
            return [];
        }
        override onDidChangeVisibleRanges = Event.None;

        override get visibleRanges() {
            return visibleRanges;
        }

        override set visibleRanges(_ranges: ICellRange[]) {
            visibleRanges = _ranges;
        }

        override getId(): string {
            return id;
        }
        override setScrollTop(scrollTop: number): void {
            cellList.scrollTop = scrollTop;
        }
        override get scrollTop(): number {
            return cellList.scrollTop;
        }
        override getLayoutInfo(): NotebookLayoutInfo {
            return {
                width: 0,
                height: 0,
                scrollHeight: cellList.getScrollHeight(),
                fontInfo: new FontInfo(
                    {
                        pixelRatio: 1,
                        fontFamily: 'mockFont',
                        fontWeight: 'normal',
                        fontSize: 14,
                        fontFeatureSettings: EditorFontLigatures.OFF,
                        fontVariationSettings: EditorFontVariations.OFF,
                        lineHeight: 19,
                        letterSpacing: 1.5,
                        isMonospace: true,
                        typicalHalfwidthCharacterWidth: 10,
                        typicalFullwidthCharacterWidth: 20,
                        canUseHalfwidthRightwardsArrow: true,
                        spaceWidth: 10,
                        middotWidth: 10,
                        wsmiddotWidth: 10,
                        maxDigitWidth: 10
                    },
                    true
                ),
                stickyHeight: 0,
                listViewOffsetTop: 0
            };
        }
    })();

    return { editor: notebookEditor, viewModel };
}

export function createTestNotebookEditor(
    instantiationService: TestInstantiationService,
    disposables: DisposableStore,
    cells: [source: string, lang: string, kind: CellKind, output?: IOutputDto[], metadata?: NotebookCellMetadata][]
): { editor: INotebookEditorDelegate; viewModel: NotebookViewModel } {
    return _createTestNotebookEditor(instantiationService, disposables, cells);
}

export async function withTestNotebookDiffModel<R = unknown>(
    originalCells: [
        source: string,
        lang: string,
        kind: CellKind,
        output?: IOutputDto[],
        metadata?: NotebookCellMetadata
    ][],
    modifiedCells: [
        source: string,
        lang: string,
        kind: CellKind,
        output?: IOutputDto[],
        metadata?: NotebookCellMetadata
    ][],
    callback: (
        diffModel: INotebookDiffEditorModel,
        disposables: DisposableStore,
        accessor: TestInstantiationService
    ) => Promise<R> | R
): Promise<R> {
    const disposables = new DisposableStore();
    const instantiationService = setupInstantiationService(disposables);
    const originalNotebook = createTestNotebookEditor(instantiationService, disposables, originalCells);
    const modifiedNotebook = createTestNotebookEditor(instantiationService, disposables, modifiedCells);
    const originalResource = new (class extends mock<IResolvedNotebookEditorModel>() {
        override get notebook() {
            return originalNotebook.viewModel.notebookDocument;
        }
        override get resource() {
            return originalNotebook.viewModel.notebookDocument.uri;
        }
    })();

    const modifiedResource = new (class extends mock<IResolvedNotebookEditorModel>() {
        override get notebook() {
            return modifiedNotebook.viewModel.notebookDocument;
        }
        override get resource() {
            return modifiedNotebook.viewModel.notebookDocument.uri;
        }
    })();

    const model = new (class extends mock<INotebookDiffEditorModel>() {
        override get original() {
            return originalResource;
        }
        override get modified() {
            return modifiedResource;
        }
    })();

    try {
        return await callback(model, disposables, instantiationService);
    } finally {
        originalNotebook.editor.dispose();
        originalNotebook.viewModel.notebookDocument.dispose();
        originalNotebook.viewModel.dispose();
        modifiedNotebook.editor.dispose();
        modifiedNotebook.viewModel.notebookDocument.dispose();
        modifiedNotebook.viewModel.dispose();
        disposables.dispose();
    }
}

interface IActiveTestNotebookEditorDelegate extends IActiveNotebookEditorDelegate {
    visibleRanges: ICellRange[];
}

export type MockNotebookCell = [
    source: string,
    lang: string,
    kind: CellKind,
    output?: IOutputDto[],
    metadata?: NotebookCellMetadata
];

export type MockDocumentSymbol = { name: string; range: object; kind?: number; children?: MockDocumentSymbol[] };

export async function withTestNotebook<R = unknown>(
    cells: MockNotebookCell[],
    callback: (
        editor: IActiveTestNotebookEditorDelegate,
        viewModel: NotebookViewModel,
        disposables: DisposableStore,
        accessor: TestInstantiationService
    ) => Promise<R> | R,
    accessor?: TestInstantiationService
): Promise<R> {
    const disposables: DisposableStore = new DisposableStore();
    const instantiationService = accessor ?? setupInstantiationService(disposables);
    const notebookEditor = _createTestNotebookEditor(instantiationService, disposables, cells);

    return runWithFakedTimers({ useFakeTimers: true }, async () => {
        try {
            return await callback(notebookEditor.editor, notebookEditor.viewModel, disposables, instantiationService);
        } finally {
            notebookEditor.editor.dispose();
            notebookEditor.viewModel.dispose();
            notebookEditor.editor.textModel.dispose();
            disposables.dispose();
        }
    });
}

export function createNotebookCellList(
    instantiationService: TestInstantiationService,
    disposables: Pick<DisposableStore, 'add'>,
    viewContext?: ViewContext
) {
    const delegate: IListVirtualDelegate<CellViewModel> = {
        getHeight(element: CellViewModel) {
            return element.getHeight(17);
        },
        getTemplateId() {
            return 'template';
        }
    };

    const baseCellRenderTemplate = new (class extends mock<BaseCellRenderTemplate>() {})();
    const renderer: IListRenderer<CellViewModel, BaseCellRenderTemplate> = {
        templateId: 'template',
        renderTemplate() {
            return baseCellRenderTemplate;
        },
        renderElement() {},
        disposeTemplate() {}
    };

    const notebookOptions = viewContext
        ? viewContext.notebookOptions
        : disposables.add(
              new NotebookOptions(
                  mainWindow,
                  false,
                  undefined,
                  instantiationService.get(IConfigurationService),
                  instantiationService.get(INotebookExecutionStateService),
                  instantiationService.get(ICodeEditorService)
              )
          );
    const cellList: NotebookCellList = disposables.add(
        instantiationService.createInstance(
            NotebookCellList,
            'NotebookCellList',
            DOM.$('container'),
            notebookOptions,
            delegate,
            [renderer],
            instantiationService.get<IContextKeyService>(IContextKeyService),
            { supportDynamicHeights: true, multipleSelectionSupport: true }
        )
    );

    return cellList;
}

export function valueBytesFromString(value: string): VSBuffer {
    return VSBuffer.fromString(value);
}

class TestCellExecution implements INotebookCellExecution {
    constructor(
        readonly notebook: URI,
        readonly cellHandle: number,
        private onComplete: () => void
    ) {}

    readonly state: NotebookCellExecutionState = NotebookCellExecutionState.Unconfirmed;

    readonly didPause: boolean = false;
    readonly isPaused: boolean = false;

    confirm(): void {}

    update(_updates: ICellExecuteUpdate[]): void {}

    complete(_complete: ICellExecutionComplete): void {
        this.onComplete();
    }
}

export class TestNotebookExecutionStateService implements INotebookExecutionStateService {
    _serviceBrand: undefined;

    private _executions = new ResourceMap<INotebookCellExecution>();

    onDidChangeExecution = new Emitter<ICellExecutionStateChangedEvent | IExecutionStateChangedEvent>().event;
    onDidChangeLastRunFailState = new Emitter<INotebookFailStateChangedEvent>().event;

    forceCancelNotebookExecutions(_notebookUri: URI): void {}

    getCellExecutionsForNotebook(_notebook: URI): INotebookCellExecution[] {
        return [];
    }

    getCellExecution(cellUri: URI): INotebookCellExecution | undefined {
        return this._executions.get(cellUri);
    }

    createCellExecution(notebook: URI, cellHandle: number): INotebookCellExecution {
        const onComplete = () => this._executions.delete(CellUri.generate(notebook, cellHandle));
        const exe = new TestCellExecution(notebook, cellHandle, onComplete);
        this._executions.set(CellUri.generate(notebook, cellHandle), exe);
        return exe;
    }

    getCellExecutionsByHandleForNotebook(_notebook: URI): Map<number, INotebookCellExecution> | undefined {
        return undefined;
    }

    getLastFailedCellForNotebook(_notebook: URI): number | undefined {
        return undefined;
    }
    getLastCompletedCellForNotebook(_notebook: URI): number | undefined {
        return undefined;
    }
    getExecution(_notebook: URI): INotebookExecution | undefined {
        return undefined;
    }
    createExecution(_notebook: URI): INotebookExecution {
        throw new Error('Method not implemented.');
    }
}

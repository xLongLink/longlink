/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DOM from '@vswork/core/browser/dom.js';
import { PixelRatio } from '@vswork/core/browser/pixelRatio.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { URI } from '@vswork/core/common/uri.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import * as nls from '@vswork/core/nls.js';
import { FontMeasurements } from '@vswork/editor/browser/config/fontMeasurements.js';
import { IEditorOptions as ICodeEditorOptions } from '@vswork/editor/common/config/editorOptions.js';
import { FontInfo } from '@vswork/editor/common/config/fontInfo.js';
import { createBareFontInfoFromRawSettings } from '@vswork/editor/common/config/fontInfoFromSettings.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IEditorOptions } from '@vswork/platform/editor/common/editor.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';

import { EditorPane } from '@/vs/workbench/browser/parts/editor/editorPane.js';
import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@/vs/workbench/common/contributions.js';
import { IEditorOpenContext } from '@/vs/workbench/common/editor.js';
import { IEditorGroup } from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import {
    IEditorResolverService,
    RegisteredEditorPriority
} from '@/vs/workbench/services/editor/common/editorResolverService.js';
import { CellUri, NOTEBOOK_OUTPUT_EDITOR_ID } from '@/vs/workbench/contrib/notebook/common/notebookCommon.js';
import { INotebookService } from '@/vs/workbench/contrib/notebook/common/notebookService.js';
import {
    CellEditState,
    IBaseCellEditorOptions,
    ICellOutputViewModel,
    ICommonCellInfo,
    IGenericCellViewModel,
    IInsetRenderOutput,
    INotebookEditorCreationOptions,
    renderMissingOutput,
    RenderOutputType
} from '@/vs/workbench/contrib/notebook/browser/notebookBrowser.js';
import { getDefaultNotebookCreationOptions } from '@/vs/workbench/contrib/notebook/browser/notebookEditorWidget.js';
import { NotebookOptions } from '@/vs/workbench/contrib/notebook/browser/notebookOptions.js';
import { BackLayerWebView, INotebookDelegateForWebview } from '@/vs/workbench/contrib/notebook/browser/view/renderers/backLayerWebView.js';
import { NotebookEventDispatcher } from '@/vs/workbench/contrib/notebook/browser/viewModel/eventDispatcher.js';
import { NotebookViewModel } from '@/vs/workbench/contrib/notebook/browser/viewModel/notebookViewModelImpl.js';
import { ViewContext } from '@/vs/workbench/contrib/notebook/browser/viewModel/viewContext.js';
import { NotebookOutputEditorInput } from '@/vs/workbench/contrib/notebook/browser/outputEditor/notebookOutputEditorInput.js';

export class NoopCellEditorOptions extends Disposable implements IBaseCellEditorOptions {
    private static fixedEditorOptions: ICodeEditorOptions = {
        scrollBeyondLastLine: false,
        scrollbar: {
            verticalScrollbarSize: 14,
            horizontal: 'auto',
            useShadows: true,
            verticalHasArrows: false,
            horizontalHasArrows: false,
            alwaysConsumeMouseWheel: false
        },
        renderLineHighlightOnlyWhenFocus: true,
        overviewRulerLanes: 0,
        lineDecorationsWidth: 0,
        folding: true,
        fixedOverflowWidgets: true,
        minimap: { enabled: false },
        renderValidationDecorations: 'on',
        lineNumbersMinChars: 3
    };

    private readonly _onDidChange = this._register(new Emitter<void>());
    readonly onDidChange: Event<void> = this._onDidChange.event;
    private _value: ICodeEditorOptions;

    get value(): Readonly<ICodeEditorOptions> {
        return this._value;
    }

    constructor() {
        super();
        this._value = Object.freeze({
            ...NoopCellEditorOptions.fixedEditorOptions,
            padding: { top: 12, bottom: 12 },
            readOnly: true
        });
    }
}

export class NotebookOutputEditor extends EditorPane implements INotebookDelegateForWebview {
    static readonly ID: string = NOTEBOOK_OUTPUT_EDITOR_ID;

    creationOptions: INotebookEditorCreationOptions = getDefaultNotebookCreationOptions();

    private _rootElement!: HTMLElement;
    private _outputWebview: BackLayerWebView<ICommonCellInfo> | null = null;

    private _fontInfo: FontInfo | undefined;

    private _notebookOptions: NotebookOptions;
    private _notebookViewModel: NotebookViewModel | undefined;

    private _isDisposed: boolean = false;
    get isDisposed() {
        return this._isDisposed;
    }

    constructor(
        group: IEditorGroup,
        @IInstantiationService
        private readonly instantiationService: IInstantiationService,
        @IThemeService themeService: IThemeService,
        @ITelemetryService telemetryService: ITelemetryService,
        @IStorageService storageService: IStorageService,
        @IConfigurationService
        private readonly configurationService: IConfigurationService,
        @INotebookService private readonly notebookService: INotebookService
    ) {
        super(NotebookOutputEditor.ID, group, telemetryService, themeService, storageService);
        this._notebookOptions = this.instantiationService.createInstance(
            NotebookOptions,
            this.window,
            false,
            undefined
        );
        this._register(this._notebookOptions);
    }

    protected createEditor(parent: HTMLElement): void {
        this._rootElement = DOM.append(parent, DOM.$('.notebook-output-editor'));
    }

    private get fontInfo() {
        if (!this._fontInfo) {
            this._fontInfo = this.createFontInfo();
        }

        return this._fontInfo;
    }

    private createFontInfo() {
        const editorOptions = this.configurationService.getValue<ICodeEditorOptions>('editor');
        return FontMeasurements.readFontInfo(
            this.window,
            createBareFontInfoFromRawSettings(editorOptions, PixelRatio.getInstance(this.window).value)
        );
    }

    private _createOriginalWebview(id: string, viewType: string, resource: URI): Promise<void> {
        this._outputWebview?.dispose();

        this._outputWebview = this.instantiationService.createInstance(
            BackLayerWebView,
            this,
            id,
            viewType,
            resource,
            { ...this._notebookOptions.computeDiffWebviewOptions(), fontFamily: this._generateFontFamily() },
            undefined
        );

        // attach the webview container to the DOM tree first
        DOM.append(this._rootElement, this._outputWebview.element);

        this._outputWebview.createWebview(this.window)?.catch(onUnexpectedError);
        this._outputWebview.element.style.width = `calc(100% - 16px)`;
        this._outputWebview.element.style.left = `16px`;
        return Promise.resolve();
    }

    private _generateFontFamily(): string {
        return (
            this.fontInfo.fontFamily ??
            `"SF Mono", Monaco, Menlo, Consolas, "Ubuntu Mono", "Liberation Mono", "DejaVu Sans Mono", "Courier New", monospace`
        );
    }

    override getTitle(): string {
        if (this.input) {
            return this.input.getName();
        }

        return nls.localize('notebookOutputEditor', 'Notebook Output Editor');
    }

    override async setInput(
        input: NotebookOutputEditorInput,
        options: IEditorOptions | undefined,
        context: IEditorOpenContext,
        token: CancellationToken
    ): Promise<void> {
        await super.setInput(input, options, context, token);

        const model = await input.resolve();
        if (!model) {
            throw new Error('Invalid notebook output editor input');
        }

        const resolvedNotebookEditorModel = model.resolvedNotebookEditorModel;

        await this._createOriginalWebview(
            generateUuid(),
            resolvedNotebookEditorModel.viewType,
            URI.from({ scheme: Schemas.vscodeNotebookCellOutput, path: '', query: 'openIn=notebookOutputEditor' })
        );

        const notebookTextModel = resolvedNotebookEditorModel.notebook;
        const eventDispatcher = this._register(new NotebookEventDispatcher());
        const editorOptions = this._register(new NoopCellEditorOptions());
        const viewContext = new ViewContext(this._notebookOptions, eventDispatcher, (_language) => editorOptions);

        this._notebookViewModel = this.instantiationService.createInstance(
            NotebookViewModel,
            notebookTextModel.viewType,
            notebookTextModel,
            viewContext,
            null,
            { isReadOnly: true }
        );

        const cellViewModel = this._notebookViewModel.getCellByHandle(model.cell.handle);
        if (!cellViewModel) {
            throw new Error('Invalid NotebookOutputEditorInput, no matching cell view model');
        }

        const cellOutputViewModel = cellViewModel.outputsViewModels.find(
            (outputViewModel) => outputViewModel.model.outputId === model.outputId
        );
        if (!cellOutputViewModel) {
            throw new Error('Invalid NotebookOutputEditorInput, no matching cell output view model');
        }

        let result: IInsetRenderOutput | undefined = undefined;

        const [mimeTypes, pick] = cellOutputViewModel.resolveMimeTypes(notebookTextModel, undefined);
        const pickedMimeTypeRenderer = cellOutputViewModel.pickedMimeType || mimeTypes[pick];
        if (mimeTypes.length !== 0) {
            const renderer = this.notebookService.getRendererInfo(pickedMimeTypeRenderer.rendererId);
            result = renderer
                ? {
                      type: RenderOutputType.Extension,
                      renderer,
                      source: cellOutputViewModel,
                      mimeType: pickedMimeTypeRenderer.mimeType
                  }
                : renderMissingOutput(cellOutputViewModel, pickedMimeTypeRenderer.mimeType);
        }

        if (!result) {
            throw new Error('No InsetRenderInfo for output');
        }

        const cellInfo: ICommonCellInfo = {
            cellId: cellViewModel.id,
            cellHandle: model.cell.handle,
            cellUri: model.cell.uri
        };

        this._outputWebview?.createOutput(cellInfo, result, 0, 0);
    }

    scheduleOutputHeightAck(cellInfo: ICommonCellInfo, outputId: string, height: number): void {
        DOM.scheduleAtNextAnimationFrame(
            this.window,
            () => {
                this._outputWebview?.ackHeight([{ cellId: cellInfo.cellId, outputId, height }]);
            },
            10
        );
    }

    async focusNotebookCell(_cell: IGenericCellViewModel, _focus: 'output' | 'editor' | 'container'): Promise<void> {}

    async focusNextNotebookCell(
        _cell: IGenericCellViewModel,
        _focus: 'output' | 'editor' | 'container'
    ): Promise<void> {}

    toggleNotebookCellSelection(_cell: IGenericCellViewModel) {
        throw new Error('Not implemented.');
    }

    getCellById(_cellId: string): IGenericCellViewModel | undefined {
        throw new Error('Not implemented');
    }

    getCellByInfo(cellInfo: ICommonCellInfo): IGenericCellViewModel {
        return this._notebookViewModel?.getCellByHandle(cellInfo.cellHandle) as IGenericCellViewModel;
    }

    layout(_dimension: DOM.Dimension, _position: DOM.IDomPosition): void {}

    setScrollTop(_scrollTop: number): void {}

    triggerScroll(_event: unknown): void {}

    getOutputRenderer(): void {}

    updateOutputHeight(
        _cellInfo: ICommonCellInfo,
        _output: ICellOutputViewModel,
        _height: number,
        _isInit: boolean,
        _source?: string
    ): void {}

    updateMarkupCellHeight(_cellId: string, _height: number, _isInit: boolean): void {}

    setMarkupCellEditState(_cellId: string, _editState: CellEditState): void {}

    didResizeOutput(_cellId: string): void {}

    didStartDragMarkupCell(_cellId: string, _event: { dragOffsetY: number }): void {}

    didDragMarkupCell(_cellId: string, _event: { dragOffsetY: number }): void {}

    didDropMarkupCell(_cellId: string, _event: { dragOffsetY: number; ctrlKey: boolean; altKey: boolean }): void {}

    didEndDragMarkupCell(_cellId: string): void {}

    updatePerformanceMetadata(_cellId: string, _executionId: string, _duration: number, _rendererId: string): void {}

    didFocusOutputInputChange(_inputFocused: boolean): void {}

    override dispose() {
        this._isDisposed = true;
        super.dispose();
    }
}

export class NotebookOutputEditorContribution implements IWorkbenchContribution {
    static readonly ID = 'workbench.contribution.notebookOutputEditorContribution';

    constructor(
        @IEditorResolverService editorResolverService: IEditorResolverService,
        @IInstantiationService
        private readonly instantiationService: IInstantiationService,
        @IUriIdentityService
        private readonly uriIdentityService: IUriIdentityService
    ) {
        editorResolverService.registerEditor(
            `${Schemas.vscodeNotebookCellOutput}:/**`,
            { id: 'notebookOutputEditor', label: 'Notebook Output Editor', priority: RegisteredEditorPriority.default },
            {
                canSupportResource: (resource: URI) => {
                    if (resource.scheme === Schemas.vscodeNotebookCellOutput) {
                        const params = new URLSearchParams(resource.query);
                        return params.get('openIn') === 'notebookOutputEditor';
                    }
                    return false;
                }
            },
            {
                createEditorInput: ({ resource, options }) => {
                    const outputUriData = CellUri.parseCellOutputUri(resource);
                    if (
                        !outputUriData ||
                        !outputUriData.notebook ||
                        outputUriData.cellIndex === undefined ||
                        outputUriData.outputIndex === undefined ||
                        !outputUriData.outputId
                    ) {
                        throw new Error('Invalid output uri for notebook output editor');
                    }

                    const notebookUri = this.uriIdentityService.asCanonicalUri(outputUriData.notebook);
                    const cellIndex = outputUriData.cellIndex;
                    const outputId = outputUriData.outputId;
                    const outputIndex = outputUriData.outputIndex;

                    const editorInput = this.instantiationService.createInstance(
                        NotebookOutputEditorInput,
                        notebookUri,
                        cellIndex,
                        outputId,
                        outputIndex
                    );
                    return Promise.resolve({ editor: editorInput, options: options });
                }
            }
        );
    }
}

registerWorkbenchContribution2(
    NotebookOutputEditorContribution.ID,
    NotebookOutputEditorContribution,
    WorkbenchPhase.BlockRestore
);

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DOM from '@vswork/core/browser/dom.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Disposable, MutableDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { autorun, derived, IObservable, observableValue } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import { MultiDiffEditorLogger } from '@vswork/editor/browser/widget/multiDiffEditor/multiDiffEditorLogging.js';
import { MultiDiffEditorViewModel } from '@vswork/editor/browser/widget/multiDiffEditor/multiDiffEditorViewModel.js';
import { MultiDiffEditorWidget } from '@vswork/editor/browser/widget/multiDiffEditor/multiDiffEditorWidget.js';
import {
    IMultiDiffEditorLayoutDebugState,
    IMultiDiffEditorViewState
} from '@vswork/editor/browser/widget/multiDiffEditor/multiDiffEditorWidgetImpl.js';
import {
    IResourceLabel,
    IWorkbenchUIElementFactory,
    MultiDiffEditorItemLabelKind
} from '@vswork/editor/browser/widget/multiDiffEditor/workbenchUIElementFactory.js';
import { DiffEditorViewMode } from '@vswork/editor/common/config/editorOptions.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { IDiffEditor } from '@vswork/editor/common/editorCommon.js';
import { IMultiDiffEditorOptions } from '@vswork/editor/common/multiDiffEditor.js';
import { ITextResourceConfigurationService } from '@vswork/editor/common/services/textResourceConfiguration.js';
import { FloatingEditorToolbarWidget } from '@vswork/editor/contrib/floatingMenu/browser/floatingMenu.js';
import { MenuId } from '@vswork/platform/actions/common/actions.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { InstantiationService } from '@vswork/platform/instantiation/common/instantiationService.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IEditorProgressService } from '@vswork/platform/progress/common/progress.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';

import { ResourceLabel } from '@/vs/workbench/browser/labels.js';
import { AbstractEditorWithViewState } from '@/vs/workbench/browser/parts/editor/editorWithViewState.js';
import { ICompositeControl } from '@/vs/workbench/common/composite.js';
import { IEditorOpenContext } from '@/vs/workbench/common/editor.js';
import { EditorInput } from '@/vs/workbench/common/editor/editorInput.js';
import { IEditorGroup, IEditorGroupsService } from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import {
    bindMultiDiffEditorFileListContextKeys,
    MULTI_DIFF_EDITOR_ID,
    MultiDiffEditorFileListEnabledContext,
    MultiDiffEditorFileListViewMode,
    observableMultiDiffEditorFileListPosition,
    observableMultiDiffEditorFileListViewMode,
    observableMultiDiffEditorFileListVisible,
    observableWorkbenchMultiDiffEditorVariant,
    sortMultiDiffEditorFileListItems,
    toggleMultiDiffEditorFileList
} from '@/vs/workbench/contrib/multiDiffEditor/common/multiDiffEditor.js';
import { IDocumentDiffItemWithMultiDiffEditorItem, MultiDiffEditorInput } from '@/vs/workbench/contrib/multiDiffEditor/browser/multiDiffEditorInput.js';
import { MultiDiffEditorWithFileListWidget } from '@/vs/workbench/contrib/multiDiffEditor/browser/multiDiffEditorWithFileListWidget.js';
import { MultiDiffEditorItem } from '@/vs/workbench/contrib/multiDiffEditor/browser/multiDiffSourceResolverService.js';

type ResourceOrder = (resources: readonly MultiDiffEditorItem[]) => readonly MultiDiffEditorItem[];

function getResourceUri(resource: MultiDiffEditorItem): URI {
    return (resource.modifiedUri ?? resource.originalUri)!;
}

/** The order of the file list for each of its view modes. */
const fileListResourceOrders: Record<MultiDiffEditorFileListViewMode, ResourceOrder> = {
    list: (resources) => sortMultiDiffEditorFileListItems(resources, getResourceUri, 'list'),
    tree: (resources) => sortMultiDiffEditorFileListItems(resources, getResourceUri, 'tree')
};

export class MultiDiffEditor extends AbstractEditorWithViewState<IMultiDiffEditorViewState> {
    static readonly ID = MULTI_DIFF_EDITOR_ID;

    private _multiDiffEditorWidget: MultiDiffEditorWidget | undefined = undefined;
    private _multiDiffEditorWithFileListWidget: MultiDiffEditorWithFileListWidget | undefined = undefined;
    private _viewModel: MultiDiffEditorViewModel | undefined;
    private readonly _contentOverlay = this._register(new MutableDisposable<MultiDiffEditorContentMenuOverlay>());
    private readonly _logger: MultiDiffEditorLogger;
    /** The order of the file list, which the diffs follow while it is used. */
    private _fileListResourceOrder: IObservable<ResourceOrder> | undefined;
    private readonly _inputResourceOrder = this._register(new MutableDisposable());
    /** Whether the input offers the changed files list. */
    private readonly _fileListAvailable = observableValue(this, true);
    /** Whether the pane is visible, as the active editor of its group. */
    private readonly _paneVisible = observableValue(this, false);

    public get viewModel(): MultiDiffEditorViewModel | undefined {
        return this._viewModel;
    }

    override get scopedContextKeyService(): IContextKeyService | undefined {
        return this._multiDiffEditorWidget?.getContextKeyService();
    }

    constructor(
        group: IEditorGroup,
        @IInstantiationService instantiationService: InstantiationService,
        @ITelemetryService telemetryService: ITelemetryService,
        @IThemeService themeService: IThemeService,
        @IStorageService private readonly storageService: IStorageService,
        @IEditorService editorService: IEditorService,
        @IEditorGroupsService editorGroupService: IEditorGroupsService,
        @ITextResourceConfigurationService
        textResourceConfigurationService: ITextResourceConfigurationService,
        @IEditorProgressService
        private editorProgressService: IEditorProgressService,
        @ILogService logService: ILogService,
        @IConfigurationService
        private readonly configurationService: IConfigurationService,
        @IContextKeyService private readonly contextKeyService: IContextKeyService
    ) {
        super(
            MultiDiffEditor.ID,
            group,
            'multiDiffEditor',
            telemetryService,
            instantiationService,
            storageService,
            textResourceConfigurationService,
            themeService,
            editorService,
            editorGroupService
        );

        this._logger = this._register(new MultiDiffEditorLogger(logService));
    }

    protected createEditor(parent: HTMLElement): void {
        const variant = observableWorkbenchMultiDiffEditorVariant(this, this.configurationService);
        const fileListVisible = observableMultiDiffEditorFileListVisible(
            this,
            this._fileListAvailable,
            this.storageService,
            this._store
        );
        const fileListViewMode = observableMultiDiffEditorFileListViewMode(this, this.storageService, this._store);
        const fileListPosition = observableMultiDiffEditorFileListPosition(this, this.storageService, this._store);
        this._fileListResourceOrder = fileListViewMode.map(this, (viewMode) => fileListResourceOrders[viewMode]);
        this._register(
            bindMultiDiffEditorFileListContextKeys(this.contextKeyService, this._paneVisible, {
                available: this._fileListAvailable,
                visible: fileListVisible,
                viewMode: fileListViewMode,
                position: fileListPosition
            })
        );
        this._multiDiffEditorWithFileListWidget = this._register(
            this.instantiationService.createInstance(
                MultiDiffEditorWithFileListWidget,
                parent,
                this.instantiationService.createInstance(WorkbenchUIElementFactory),
                { variant: variant.get() },
                fileListVisible,
                fileListViewMode,
                fileListPosition
            )
        );
        this._multiDiffEditorWidget = this._multiDiffEditorWithFileListWidget.multiDiffEditorWidget;
        let currentVariant = variant.get();
        this._register(
            autorun((reader) => {
                const nextVariant = variant.read(reader);
                if (nextVariant === currentVariant) {
                    return;
                }
                currentVariant = nextVariant;
                this._multiDiffEditorWidget?.setVariant(nextVariant);
                this._createContentOverlay();
            })
        );

        this._register(
            this._multiDiffEditorWidget.onDidChangeActiveControl(() => {
                this._onDidChangeControl.fire();
            })
        );

        this._createContentOverlay();
    }

    private _createContentOverlay(): void {
        const widget = this._multiDiffEditorWidget;
        if (!widget) {
            return;
        }
        this._contentOverlay.value = new MultiDiffEditorContentMenuOverlay(
            widget.getRootElement(),
            widget.getContextKeyService(),
            widget.getScopedInstantiationService()
        );
        this._contentOverlay.value.updateResource(
            this.input instanceof MultiDiffEditorInput ? this.input.resource : undefined
        );
    }

    override async setInput(
        input: MultiDiffEditorInput,
        options: IMultiDiffEditorOptions | undefined,
        context: IEditorOpenContext,
        token: CancellationToken
    ): Promise<void> {
        await super.setInput(input, options, context, token);
        this._fileListAvailable.set(input.showFileList, undefined);
        // Order the diffs like the file list before the view model is created, unless the input has none. The input keeps
        // the order when the list is no longer shown, so that the diffs do not move when it is shown again.
        const fileListResourceOrder = this._fileListResourceOrder;
        this._inputResourceOrder.value =
            fileListResourceOrder && input.showFileList
                ? autorun((reader) => input.setResourceOrder(fileListResourceOrder.read(reader)))
                : undefined;
        this._viewModel = await input.getViewModel();
        this._contentOverlay.value?.updateResource(input.resource);

        // Apply the view model and any restored view state together so the widget's
        // automatic first-change navigation sees the restored state instead of
        // navigating to the first file.
        const viewState = this.loadEditorViewState(input, context);
        this._logger.log('editor set input', {
            resource: input.resource,
            preserveFocus: !!options?.preserveFocus,
            hasPersistedViewState: !!viewState,
            reveal:
                options?.viewState?.revealData?.resource.modified ?? options?.viewState?.revealData?.resource.original
        });
        this._multiDiffEditorWidget!.setViewModel(this._viewModel, {
            preserveFocus: options?.preserveFocus,
            viewState
        });

        this._applyOptions(options);
    }

    override setOptions(options: IMultiDiffEditorOptions | undefined): void {
        this._applyOptions(options);
    }

    protected override setEditorVisible(visible: boolean): void {
        this._paneVisible.set(visible, undefined);
        super.setEditorVisible(visible);
        this._multiDiffEditorWithFileListWidget?.setVisible(visible);
    }

    private _applyOptions(options: IMultiDiffEditorOptions | undefined): void {
        const viewState = options?.viewState;
        if (!viewState || !viewState.revealData) {
            return;
        }
        this._multiDiffEditorWidget?.reveal(viewState.revealData.resource, {
            range: viewState.revealData.range ? Range.lift(viewState.revealData.range) : undefined,
            highlight: true
        });
    }

    override clearInput(): void {
        this._logger.log('editor clear input');
        this._inputResourceOrder.clear();
        super.clearInput();
        this._contentOverlay.value?.updateResource(undefined);
        this._multiDiffEditorWidget!.setViewModel(undefined);
    }

    layout(dimension: DOM.Dimension): void {
        this._multiDiffEditorWithFileListWidget!.layout(dimension);
    }

    /** Moves focus into the changed files list, showing it first when the user has hidden it. Does nothing unless the input offers the list. */
    public focusFileList(): void {
        if (!this._multiDiffEditorWithFileListWidget || !this._fileListAvailable.get()) {
            return;
        }
        if (!MultiDiffEditorFileListEnabledContext.getValue(this.contextKeyService)) {
            toggleMultiDiffEditorFileList(this.storageService);
        }
        this._multiDiffEditorWithFileListWidget.focusFileList();
    }

    override getControl(): ICompositeControl | undefined {
        return this._multiDiffEditorWidget!.getActiveControl();
    }

    setDiffEditorLayoutOptions(mode: DiffEditorViewMode, wordWrap: 'off' | 'on' | 'inherit'): void {
        this._multiDiffEditorWidget?.setDiffLayoutOptions(mode, wordWrap);
    }

    resetDiffEditorWidthBasedLayout(): void {
        this._multiDiffEditorWidget?.resetWidthBasedLayout();
    }

    override focus(): void {
        super.focus();

        this._multiDiffEditorWidget?.focus();
    }

    override hasFocus(): boolean {
        return this._multiDiffEditorWidget?.getActiveControl()?.hasTextFocus() || super.hasFocus();
    }

    protected override computeEditorViewState(_resource: URI): IMultiDiffEditorViewState | undefined {
        return this._multiDiffEditorWidget!.getViewState();
    }

    protected override tracksEditorViewState(input: EditorInput): boolean {
        return input instanceof MultiDiffEditorInput;
    }

    protected override toEditorViewStateResource(input: EditorInput): URI | undefined {
        return (input as MultiDiffEditorInput).resource;
    }

    public tryGetCodeEditor(resource: URI): { diffEditor: IDiffEditor; editor: ICodeEditor } | undefined {
        return this._multiDiffEditorWidget!.tryGetCodeEditor(resource);
    }

    public findDocumentDiffItem(resource: URI): MultiDiffEditorItem | undefined {
        const i = this._multiDiffEditorWidget!.findDocumentDiffItem(resource);
        if (!i) {
            return undefined;
        }
        const i2 = i as IDocumentDiffItemWithMultiDiffEditorItem;
        return i2.multiDiffEditorItem;
    }

    public goToNextChange(): void {
        this._multiDiffEditorWidget?.goToNextChange();
    }

    public goToPreviousChange(): void {
        this._multiDiffEditorWidget?.goToPreviousChange();
    }

    public getLayoutDebugState(): IObservable<IMultiDiffEditorLayoutDebugState> {
        return this._multiDiffEditorWidget!.getLayoutDebugState();
    }

    public async showWhile(promise: Promise<unknown>): Promise<void> {
        return this.editorProgressService.showWhile(promise);
    }
}

class MultiDiffEditorContentMenuOverlay extends Disposable {
    private readonly resourceObs = observableValue<URI | undefined>(this, undefined);

    constructor(root: HTMLElement, contextKeyService: IContextKeyService, instantiationService: IInstantiationService) {
        super();

        // Widget
        const widget = instantiationService.createInstance(
            FloatingEditorToolbarWidget,
            MenuId.MultiDiffEditorContent,
            contextKeyService,
            this.resourceObs
        );
        widget.element.classList.add('multi-diff-root-floating-menu');
        this._register(widget);

        // Derived to show/hide
        const showToolbarObs = derived((reader) => {
            const resource = this.resourceObs.read(reader);
            const hasActions = widget.hasActions.read(reader);

            return resource !== undefined && hasActions;
        });

        this._register(
            autorun((reader) => {
                const showToolbar = showToolbarObs.read(reader);
                if (!showToolbar) {
                    return;
                }

                root.appendChild(widget.element);
                reader.store.add(
                    toDisposable(() => {
                        widget.element.remove();
                    })
                );
            })
        );
    }

    public updateResource(resource: URI | undefined): void {
        this.resourceObs.set(resource, undefined);
    }
}

class WorkbenchUIElementFactory implements IWorkbenchUIElementFactory {
    constructor(
        @IInstantiationService
        private readonly _instantiationService: IInstantiationService,
        @IEditorService private readonly editorService: IEditorService
    ) {}

    createResourceLabel(element: HTMLElement, _kind: MultiDiffEditorItemLabelKind): IResourceLabel {
        const label = this._instantiationService.createInstance(ResourceLabel, element, {});
        return {
            setUri(uri, options = {}) {
                if (!uri) {
                    label.element.clear();
                } else {
                    label.element.setFile(uri, { strikethrough: options.strikethrough });
                }
            },
            dispose() {
                label.dispose();
            }
        };
    }

    openDiffEditor(original: URI, modified: URI): void {
        void this.editorService.openEditor({
            original: { resource: original },
            modified: { resource: modified },
            options: { pinned: true }
        });
    }
}

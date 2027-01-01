/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Iterable } from '@vswork/core/common/iterator.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { Disposable, IDisposable } from '@vswork/core/common/lifecycle.js';
import { parse } from '@vswork/core/common/marshalling.js';
import { Schemas } from '@vswork/core/common/network.js';
import { extname, isEqual } from '@vswork/core/common/resources.js';
import { isFalsyOrWhitespace } from '@vswork/core/common/strings.js';
import { URI, UriComponents } from '@vswork/core/common/uri.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { IBulkEditService } from '@vswork/editor/browser/services/bulkEditService.js';
import { EditOperation } from '@vswork/editor/common/core/editOperation.js';
import { PLAINTEXT_LANGUAGE_ID } from '@vswork/editor/common/languages/modesRegistry.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ITextModelContentProvider, ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import { peekViewBorder } from '@vswork/editor/contrib/peekView/browser/peekView.js';
import { Context as SuggestContext } from '@vswork/editor/contrib/suggest/browser/suggest.js';
import { ILocalizedString } from '@vswork/platform/action/common/action.js';
import { Action2, MenuId, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import {
    Extensions as ConfigurationExtensions,
    IConfigurationRegistry
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { IsLinuxContext, IsWindowsContext } from '@vswork/platform/contextkey/common/contextkeys.js';
import { EditorActivation, ITextResourceEditorInput } from '@vswork/platform/editor/common/editor.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IInstantiationService, ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import {
    contrastBorder,
    ifDefinedThenElse,
    listInactiveSelectionBackground,
    registerColor
} from '@vswork/platform/theme/common/colorRegistry.js';

import { EditorPaneDescriptor, IEditorPaneRegistry } from '@/vs/workbench/browser/editor.js';
import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@/vs/workbench/common/contributions.js';
import {
    EditorExtensions,
    EditorsOrder,
    IEditorControl,
    IEditorFactoryRegistry,
    IEditorSerializer,
    IUntypedEditorInput
} from '@/vs/workbench/common/editor.js';
import { EditorInput } from '@/vs/workbench/common/editor/editorInput.js';
import { PANEL_BORDER } from '@/vs/workbench/common/theme.js';
import { columnToEditorGroup } from '@/vs/workbench/services/editor/common/editorGroupColumn.js';
import { IEditorGroupsService } from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import {
    IEditorResolverService,
    RegisteredEditorPriority
} from '@/vs/workbench/services/editor/common/editorResolverService.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { IExtensionService } from '@/vs/workbench/services/extensions/common/extensions.js';
import { IWorkingCopyIdentifier } from '@/vs/workbench/services/workingCopy/common/workingCopy.js';
import {
    IWorkingCopyEditorHandler,
    IWorkingCopyEditorService
} from '@/vs/workbench/services/workingCopy/common/workingCopyEditorService.js';
import { ResourceNotebookCellEdit } from '@/vs/workbench/contrib/bulkEdit/browser/bulkCellEdits.js';
import { NOTEBOOK_EDITOR_WIDGET_ACTION_WEIGHT } from '@/vs/workbench/contrib/notebook/browser/controller/coreActions.js';
import { INotebookEditorOptions } from '@/vs/workbench/contrib/notebook/browser/notebookBrowser.js';
import * as icons from '@/vs/workbench/contrib/notebook/browser/notebookIcons.js';
import { INotebookEditorService } from '@/vs/workbench/contrib/notebook/browser/services/notebookEditorService.js';
import {
    CellEditType,
    CellKind,
    CellUri,
    INTERACTIVE_WINDOW_EDITOR_ID,
    NotebookSetting,
    NotebookWorkingCopyTypeIdentifier
} from '@/vs/workbench/contrib/notebook/common/notebookCommon.js';
import {
    InteractiveWindowOpen,
    IS_COMPOSITE_NOTEBOOK,
    NOTEBOOK_EDITOR_FOCUSED
} from '@/vs/workbench/contrib/notebook/common/notebookContextKeys.js';
import { INotebookKernelService } from '@/vs/workbench/contrib/notebook/common/notebookKernelService.js';
import { INotebookService } from '@/vs/workbench/contrib/notebook/common/notebookService.js';
import { isReplEditorControl, ReplEditorControl } from '@/vs/workbench/contrib/replNotebook/browser/replEditor.js';
import { INTERACTIVE_INPUT_CURSOR_BOUNDARY, ReplEditorSettings } from '@/vs/workbench/contrib/interactive/browser/interactiveCommon.js';
import { IInteractiveDocumentService, InteractiveDocumentService } from '@/vs/workbench/contrib/interactive/browser/interactiveDocumentService.js';
import { InteractiveEditor } from '@/vs/workbench/contrib/interactive/browser/interactiveEditor.js';
import { InteractiveEditorInput } from '@/vs/workbench/contrib/interactive/browser/interactiveEditorInput.js';
import { IInteractiveHistoryService, InteractiveHistoryService } from '@/vs/workbench/contrib/interactive/browser/interactiveHistoryService.js';

const interactiveWindowCategory: ILocalizedString = localize2('interactiveWindow', 'Interactive Window');

Registry.as<IEditorPaneRegistry>(EditorExtensions.EditorPane).registerEditorPane(
    EditorPaneDescriptor.create(InteractiveEditor, INTERACTIVE_WINDOW_EDITOR_ID, 'Interactive Window'),
    [new SyncDescriptor(InteractiveEditorInput)]
);

export class InteractiveDocumentContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.interactiveDocument';

    constructor(
        @INotebookService notebookService: INotebookService,
        @IEditorResolverService editorResolverService: IEditorResolverService,
        @IEditorService editorService: IEditorService,
        @IInstantiationService
        private readonly instantiationService: IInstantiationService
    ) {
        super();

        const info = notebookService.getContributedNotebookType('interactive');

        // We need to contribute a notebook type for the Interactive Window to provide notebook models.
        if (!info) {
            this._register(
                notebookService.registerContributedNotebookType('interactive', {
                    providerDisplayName: 'Interactive Notebook',
                    displayName: 'Interactive',
                    filenamePattern: ['*.interactive'],
                    priority: RegisteredEditorPriority.builtin
                })
            );
        }

        editorResolverService.registerEditor(
            `${Schemas.vscodeInteractiveInput}:/**`,
            {
                id: 'vscode-interactive-input',
                label: 'Interactive Editor',
                priority: RegisteredEditorPriority.exclusive
            },
            { canSupportResource: (uri) => uri.scheme === Schemas.vscodeInteractiveInput, singlePerResource: true },
            {
                createEditorInput: ({ resource }) => {
                    const editorInput = editorService
                        .findEditors(
                            { resource, editorId: 'interactive', typeId: InteractiveEditorInput.ID },
                            { order: EditorsOrder.SEQUENTIAL }
                        )
                        .at(0);
                    return editorInput!;
                }
            }
        );

        editorResolverService.registerEditor(
            `*.interactive`,
            { id: 'interactive', label: 'Interactive Editor', priority: RegisteredEditorPriority.exclusive },
            {
                canSupportResource: (uri) =>
                    (uri.scheme === Schemas.untitled && extname(uri) === '.interactive') ||
                    (uri.scheme === Schemas.vscodeNotebookCell && extname(uri) === '.interactive'),
                singlePerResource: true
            },
            {
                createEditorInput: ({ resource, options }) => {
                    const data = CellUri.parse(resource);
                    let cellOptions: ITextResourceEditorInput | undefined;
                    let iwResource = resource;

                    if (data) {
                        cellOptions = { resource, options };
                        iwResource = data.notebook;
                    }

                    const notebookOptions: INotebookEditorOptions | undefined = {
                        ...options,
                        cellOptions,
                        cellRevealType: undefined,
                        cellSelections: undefined,
                        isReadOnly: undefined,
                        viewState: undefined,
                        indexedCellOptions: undefined
                    };

                    const editorInput = createEditor(iwResource, this.instantiationService);
                    return { editor: editorInput, options: notebookOptions };
                },
                createUntitledEditorInput: ({ resource, options }) => {
                    if (!resource) {
                        throw new Error('Interactive window editors must have a resource name');
                    }
                    const data = CellUri.parse(resource);
                    let cellOptions: ITextResourceEditorInput | undefined;

                    if (data) {
                        cellOptions = { resource, options };
                    }

                    const notebookOptions: INotebookEditorOptions = {
                        ...options,
                        cellOptions,
                        cellRevealType: undefined,
                        cellSelections: undefined,
                        isReadOnly: undefined,
                        viewState: undefined,
                        indexedCellOptions: undefined
                    };

                    const editorInput = createEditor(resource, this.instantiationService);
                    return { editor: editorInput, options: notebookOptions };
                }
            }
        );
    }
}

class InteractiveInputContentProvider implements ITextModelContentProvider {
    static readonly ID = 'workbench.contrib.interactiveInputContentProvider';

    private readonly _registration: IDisposable;

    constructor(
        @ITextModelService textModelService: ITextModelService,
        @IModelService private readonly _modelService: IModelService
    ) {
        this._registration = textModelService.registerTextModelContentProvider(Schemas.vscodeInteractiveInput, this);
    }

    dispose(): void {
        this._registration.dispose();
    }

    provideTextContent(resource: URI): Promise<ITextModel | null> {
        return asPromise(() => {
            const existing = this._modelService.getModel(resource);
            if (existing) {
                return existing;
            }
            const result: ITextModel | null = this._modelService.createModel('', null, resource, false);
            return result;
        });
    }
}

function createEditor(resource: URI, instantiationService: IInstantiationService): EditorInput {
    const counter = /\/Interactive-(\d+)/.exec(resource.path);
    const inputBoxPath = counter && counter[1] ? `/InteractiveInput-${counter[1]}` : 'InteractiveInput';
    const inputUri = URI.from({ scheme: Schemas.vscodeInteractiveInput, path: inputBoxPath });
    const editorInput = InteractiveEditorInput.create(instantiationService, resource, inputUri);

    return editorInput;
}

class InteractiveWindowWorkingCopyEditorHandler
    extends Disposable
    implements IWorkbenchContribution, IWorkingCopyEditorHandler
{
    static readonly ID = 'workbench.contrib.interactiveWindowWorkingCopyEditorHandler';

    constructor(
        @IInstantiationService
        private readonly _instantiationService: IInstantiationService,
        @IWorkingCopyEditorService
        private readonly _workingCopyEditorService: IWorkingCopyEditorService,
        @IExtensionService private readonly _extensionService: IExtensionService
    ) {
        super();

        this._installHandler()?.catch(onUnexpectedError);
    }

    handles(workingCopy: IWorkingCopyIdentifier): boolean {
        const viewType = this._getViewType(workingCopy);
        return !!viewType && viewType === 'interactive';
    }

    isOpen(workingCopy: IWorkingCopyIdentifier, editor: EditorInput): boolean {
        if (!this.handles(workingCopy)) {
            return false;
        }

        return editor instanceof InteractiveEditorInput && isEqual(workingCopy.resource, editor.resource);
    }

    createEditor(workingCopy: IWorkingCopyIdentifier): EditorInput {
        return createEditor(workingCopy.resource, this._instantiationService);
    }

    private async _installHandler(): Promise<void> {
        await this._extensionService.whenInstalledExtensionsRegistered();

        this._register(this._workingCopyEditorService.registerHandler(this));
    }

    private _getViewType(workingCopy: IWorkingCopyIdentifier): string | undefined {
        return NotebookWorkingCopyTypeIdentifier.parse(workingCopy.typeId)?.viewType;
    }
}

registerWorkbenchContribution2(
    InteractiveDocumentContribution.ID,
    InteractiveDocumentContribution,
    WorkbenchPhase.BlockRestore
);
registerWorkbenchContribution2(InteractiveInputContentProvider.ID, InteractiveInputContentProvider, {
    editorTypeId: INTERACTIVE_WINDOW_EDITOR_ID
});
registerWorkbenchContribution2(
    InteractiveWindowWorkingCopyEditorHandler.ID,
    InteractiveWindowWorkingCopyEditorHandler,
    { editorTypeId: INTERACTIVE_WINDOW_EDITOR_ID }
);

type interactiveEditorInputData = { resource: URI; inputResource: URI; name: string; language: string };

export class InteractiveEditorSerializer implements IEditorSerializer {
    public static readonly ID = InteractiveEditorInput.ID;

    canSerialize(editor: EditorInput): editor is InteractiveEditorInput {
        if (!(editor instanceof InteractiveEditorInput)) {
            return false;
        }

        return URI.isUri(editor.primary.resource) && URI.isUri(editor.inputResource);
    }

    serialize(input: EditorInput): string | undefined {
        if (!this.canSerialize(input)) {
            return undefined;
        }

        return JSON.stringify({
            resource: input.primary.resource,
            inputResource: input.inputResource,
            name: input.getName(),
            language: input.language
        });
    }

    deserialize(instantiationService: IInstantiationService, raw: string) {
        const data = parse<interactiveEditorInputData>(raw);
        if (!data) {
            return undefined;
        }
        const { resource, inputResource, name, language } = data;
        if (!URI.isUri(resource) || !URI.isUri(inputResource)) {
            return undefined;
        }

        const input = InteractiveEditorInput.create(instantiationService, resource, inputResource, name, language);
        return input;
    }
}

Registry.as<IEditorFactoryRegistry>(EditorExtensions.EditorFactory).registerEditorSerializer(
    InteractiveEditorSerializer.ID,
    InteractiveEditorSerializer
);

registerSingleton(IInteractiveHistoryService, InteractiveHistoryService, InstantiationType.Delayed);
registerSingleton(IInteractiveDocumentService, InteractiveDocumentService, InstantiationType.Delayed);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: '_interactive.open',
                title: localize2('interactive.open', 'Open Interactive Window'),
                f1: false,
                category: interactiveWindowCategory,
                metadata: {
                    description: localize('interactive.open', 'Open Interactive Window'),
                    args: [
                        {
                            name: 'showOptions',
                            description: 'Show Options',
                            schema: {
                                type: 'object',
                                properties: {
                                    viewColumn: { type: 'number', default: -1 },
                                    preserveFocus: { type: 'boolean', default: true }
                                }
                            }
                        },
                        { name: 'resource', description: 'Interactive resource Uri', isOptional: true },
                        { name: 'controllerId', description: 'Notebook controller Id', isOptional: true },
                        { name: 'title', description: 'Notebook editor title', isOptional: true }
                    ]
                }
            });
        }

        async run(
            accessor: ServicesAccessor,
            showOptions?: number | { viewColumn?: number; preserveFocus?: boolean },
            resource?: URI,
            id?: string,
            title?: string
        ): Promise<{ notebookUri: URI; inputUri: URI; notebookEditorId?: string }> {
            const editorService = accessor.get(IEditorService);
            const editorGroupService = accessor.get(IEditorGroupsService);
            const historyService = accessor.get(IInteractiveHistoryService);
            const kernelService = accessor.get(INotebookKernelService);
            const logService = accessor.get(ILogService);
            const configurationService = accessor.get(IConfigurationService);
            const group = columnToEditorGroup(
                editorGroupService,
                configurationService,
                typeof showOptions === 'number' ? showOptions : showOptions?.viewColumn
            );
            const editorOptions = {
                activation: EditorActivation.PRESERVE,
                preserveFocus: typeof showOptions !== 'number' ? (showOptions?.preserveFocus ?? false) : false
            };

            if (resource && extname(resource) === '.interactive') {
                logService.debug('Open interactive window from resource:', resource.toString());
                const resourceUri = URI.revive(resource);
                const editors = editorService
                    .findEditors(resourceUri)
                    .filter(
                        (id) =>
                            id.editor instanceof InteractiveEditorInput &&
                            id.editor.resource?.toString() === resourceUri.toString()
                    );
                if (editors.length) {
                    logService.debug('Find existing interactive window:', resource.toString());
                    const editorInput = editors[0].editor as InteractiveEditorInput;
                    const currentGroup = editors[0].groupId;
                    const editor = await editorService.openEditor(editorInput, editorOptions, currentGroup);
                    const editorControl = editor?.getControl() as ReplEditorControl;

                    return {
                        notebookUri: editorInput.resource,
                        inputUri: editorInput.inputResource,
                        notebookEditorId: editorControl?.notebookEditor?.getId()
                    };
                }
            }

            const existingNotebookDocument = new Set<string>();
            editorService.getEditors(EditorsOrder.SEQUENTIAL).forEach((editor) => {
                if (editor.editor.resource) {
                    existingNotebookDocument.add(editor.editor.resource.toString());
                }
            });

            let notebookUri: URI | undefined;
            let inputUri: URI | undefined;
            let counter = 1;
            do {
                notebookUri = URI.from({ scheme: Schemas.untitled, path: `/Interactive-${counter}.interactive` });
                inputUri = URI.from({ scheme: Schemas.vscodeInteractiveInput, path: `/InteractiveInput-${counter}` });

                counter++;
            } while (existingNotebookDocument.has(notebookUri.toString()));
            InteractiveEditorInput.setName(notebookUri, title);

            logService.debug('Open new interactive window:', notebookUri.toString(), inputUri.toString());

            if (id) {
                const allKernels = kernelService.getMatchingKernel({
                    uri: notebookUri,
                    notebookType: 'interactive'
                }).all;
                const preferredKernel = allKernels.find((kernel) => kernel.id === id);
                if (preferredKernel) {
                    kernelService.preselectKernelForNotebook(preferredKernel, {
                        uri: notebookUri,
                        notebookType: 'interactive'
                    });
                }
            }

            historyService.clearHistory(notebookUri);
            const editorInput: IUntypedEditorInput = { resource: notebookUri, options: editorOptions };
            const editorPane = await editorService.openEditor(editorInput, group);
            const editorControl = editorPane?.getControl() as ReplEditorControl;
            // Extensions must retain references to these URIs to manipulate the interactive editor
            logService.debug(
                'New interactive window opened. Notebook editor id',
                editorControl?.notebookEditor?.getId()
            );
            return { notebookUri, inputUri, notebookEditorId: editorControl?.notebookEditor?.getId() };
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'interactive.execute',
                title: localize2('interactive.execute', 'Execute Code'),
                category: interactiveWindowCategory,
                keybinding: [
                    {
                        // when: NOTEBOOK_CELL_LIST_FOCUSED,
                        when: ContextKeyExpr.and(
                            IS_COMPOSITE_NOTEBOOK,
                            ContextKeyExpr.equals('activeEditor', 'workbench.editor.interactive')
                        ),
                        primary: KeyMod.CtrlCmd | KeyCode.Enter,
                        weight: NOTEBOOK_EDITOR_WIDGET_ACTION_WEIGHT
                    },
                    {
                        when: ContextKeyExpr.and(
                            IS_COMPOSITE_NOTEBOOK,
                            ContextKeyExpr.equals('activeEditor', 'workbench.editor.interactive'),
                            ContextKeyExpr.equals('config.interactiveWindow.executeWithShiftEnter', true)
                        ),
                        primary: KeyMod.Shift | KeyCode.Enter,
                        weight: NOTEBOOK_EDITOR_WIDGET_ACTION_WEIGHT
                    },
                    {
                        when: ContextKeyExpr.and(
                            IS_COMPOSITE_NOTEBOOK,
                            ContextKeyExpr.equals('activeEditor', 'workbench.editor.interactive'),
                            ContextKeyExpr.equals('config.interactiveWindow.executeWithShiftEnter', false)
                        ),
                        primary: KeyCode.Enter,
                        weight: NOTEBOOK_EDITOR_WIDGET_ACTION_WEIGHT
                    }
                ],
                menu: [{ id: MenuId.InteractiveInputExecute }],
                icon: icons.executeIcon,
                f1: false,
                metadata: {
                    description: 'Execute the Contents of the Input Box',
                    args: [{ name: 'resource', description: 'Interactive resource Uri', isOptional: true }]
                }
            });
        }

        async run(accessor: ServicesAccessor, context?: UriComponents): Promise<void> {
            const editorService = accessor.get(IEditorService);
            const bulkEditService = accessor.get(IBulkEditService);
            const historyService = accessor.get(IInteractiveHistoryService);
            const notebookEditorService = accessor.get(INotebookEditorService);
            let editorControl: IEditorControl | undefined;
            if (context) {
                const resourceUri = URI.revive(context);
                const editors = editorService.findEditors(resourceUri);
                for (const found of editors) {
                    if (found.editor.typeId === InteractiveEditorInput.ID) {
                        const editor = await editorService.openEditor(found.editor, found.groupId);
                        editorControl = editor?.getControl();
                        break;
                    }
                }
            } else {
                editorControl = editorService.activeEditorPane?.getControl();
            }

            if (editorControl && isReplEditorControl(editorControl) && editorControl.notebookEditor) {
                const notebookDocument = editorControl.notebookEditor.textModel;
                const textModel = editorControl.activeCodeEditor?.getModel();
                const activeKernel = editorControl.notebookEditor.activeKernel;
                const language = activeKernel?.supportedLanguages[0] ?? PLAINTEXT_LANGUAGE_ID;

                if (notebookDocument && textModel && editorControl.activeCodeEditor) {
                    const index = notebookDocument.length;
                    const value = textModel.getValue();

                    if (isFalsyOrWhitespace(value)) {
                        return;
                    }

                    historyService.replaceLast(notebookDocument.uri, value);
                    historyService.addToHistory(notebookDocument.uri, '');
                    textModel.setValue('');

                    const collapseState =
                        editorControl.notebookEditor.notebookOptions.getDisplayOptions()
                            .interactiveWindowCollapseCodeCells === 'fromEditor'
                            ? { inputCollapsed: false, outputCollapsed: false }
                            : undefined;

                    await bulkEditService.apply([
                        new ResourceNotebookCellEdit(notebookDocument.uri, {
                            editType: CellEditType.Replace,
                            index: index,
                            count: 0,
                            cells: [
                                {
                                    cellKind: CellKind.Code,
                                    mime: undefined,
                                    language,
                                    source: value,
                                    outputs: [],
                                    metadata: {},
                                    collapseState
                                }
                            ]
                        })
                    ]);

                    // reveal the cell into view first
                    const range = { start: index, end: index + 1 };
                    editorControl.notebookEditor.revealCellRangeInView(range);
                    await editorControl.notebookEditor.executeNotebookCells(
                        editorControl.notebookEditor.getCellsInRange({ start: index, end: index + 1 })
                    );

                    // update the selection and focus in the extension host model
                    const editor = notebookEditorService.getNotebookEditor(editorControl.notebookEditor.getId());
                    if (editor) {
                        editor.setSelections([range]);
                        editor.setFocus(range);
                    }
                }
            }
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'interactive.input.clear',
                title: localize2('interactive.input.clear', 'Clear the interactive window input editor contents'),
                category: interactiveWindowCategory,
                f1: false
            });
        }

        run(accessor: ServicesAccessor): Promise<void> {
            return asPromise(() => {
                const editorService = accessor.get(IEditorService);
                const editorControl = editorService.activeEditorPane?.getControl();

                if (editorControl && isReplEditorControl(editorControl) && editorControl.notebookEditor) {
                    const notebookDocument = editorControl.notebookEditor.textModel;
                    const editor = editorControl.activeCodeEditor;
                    const range = editor?.getModel()?.getFullModelRange();

                    if (notebookDocument && editor && range) {
                        editor.executeEdits('', [EditOperation.replace(range, null)]);
                    }
                }
            });
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'interactive.history.previous',
                title: localize2('interactive.history.previous', 'Previous value in history'),
                category: interactiveWindowCategory,
                f1: false,
                keybinding: {
                    when: ContextKeyExpr.and(
                        INTERACTIVE_INPUT_CURSOR_BOUNDARY.notEqualsTo('bottom'),
                        INTERACTIVE_INPUT_CURSOR_BOUNDARY.notEqualsTo('none'),
                        SuggestContext.Visible.toNegated()
                    ),
                    primary: KeyCode.UpArrow,
                    weight: KeybindingWeight.WorkbenchContrib
                },
                precondition: ContextKeyExpr.and(IS_COMPOSITE_NOTEBOOK, NOTEBOOK_EDITOR_FOCUSED.negate())
            });
        }

        run(accessor: ServicesAccessor): Promise<void> {
            return asPromise(() => {
                const editorService = accessor.get(IEditorService);
                const historyService = accessor.get(IInteractiveHistoryService);
                const editorControl = editorService.activeEditorPane?.getControl();

                if (editorControl && isReplEditorControl(editorControl) && editorControl.notebookEditor) {
                    const notebookDocument = editorControl.notebookEditor.textModel;
                    const textModel = editorControl.activeCodeEditor?.getModel();

                    if (notebookDocument && textModel) {
                        const previousValue = historyService.getPreviousValue(notebookDocument.uri);
                        if (previousValue) {
                            textModel.setValue(previousValue);
                        }
                    }
                }
            });
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'interactive.history.next',
                title: localize2('interactive.history.next', 'Next value in history'),
                category: interactiveWindowCategory,
                f1: false,
                keybinding: {
                    when: ContextKeyExpr.and(
                        INTERACTIVE_INPUT_CURSOR_BOUNDARY.notEqualsTo('top'),
                        INTERACTIVE_INPUT_CURSOR_BOUNDARY.notEqualsTo('none'),
                        SuggestContext.Visible.toNegated()
                    ),
                    primary: KeyCode.DownArrow,
                    weight: KeybindingWeight.WorkbenchContrib
                },
                precondition: ContextKeyExpr.and(IS_COMPOSITE_NOTEBOOK, NOTEBOOK_EDITOR_FOCUSED.negate())
            });
        }

        run(accessor: ServicesAccessor): Promise<void> {
            return asPromise(() => {
                const editorService = accessor.get(IEditorService);
                const historyService = accessor.get(IInteractiveHistoryService);
                const editorControl = editorService.activeEditorPane?.getControl();

                if (editorControl && isReplEditorControl(editorControl) && editorControl.notebookEditor) {
                    const notebookDocument = editorControl.notebookEditor.textModel;
                    const textModel = editorControl.activeCodeEditor?.getModel();

                    if (notebookDocument && textModel) {
                        const nextValue = historyService.getNextValue(notebookDocument.uri);
                        if (nextValue !== null) {
                            textModel.setValue(nextValue);
                        }
                    }
                }
            });
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'interactive.scrollToTop',
                title: localize('interactiveScrollToTop', 'Scroll to Top'),
                keybinding: {
                    when: ContextKeyExpr.equals('activeEditor', 'workbench.editor.interactive'),
                    primary: KeyMod.CtrlCmd | KeyCode.Home,
                    mac: { primary: KeyMod.CtrlCmd | KeyCode.UpArrow },
                    weight: KeybindingWeight.WorkbenchContrib
                },
                category: interactiveWindowCategory
            });
        }

        run(accessor: ServicesAccessor): Promise<void> {
            return asPromise(() => {
                const editorService = accessor.get(IEditorService);
                const editorControl = editorService.activeEditorPane?.getControl();

                if (editorControl && isReplEditorControl(editorControl) && editorControl.notebookEditor) {
                    if (editorControl.notebookEditor.getLength() === 0) {
                        return;
                    }

                    editorControl.notebookEditor.revealCellRangeInView({ start: 0, end: 1 });
                }
            });
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'interactive.scrollToBottom',
                title: localize('interactiveScrollToBottom', 'Scroll to Bottom'),
                keybinding: {
                    when: ContextKeyExpr.equals('activeEditor', 'workbench.editor.interactive'),
                    primary: KeyMod.CtrlCmd | KeyCode.End,
                    mac: { primary: KeyMod.CtrlCmd | KeyCode.DownArrow },
                    weight: KeybindingWeight.WorkbenchContrib
                },
                category: interactiveWindowCategory
            });
        }

        run(accessor: ServicesAccessor): Promise<void> {
            return asPromise(() => {
                const editorService = accessor.get(IEditorService);
                const editorControl = editorService.activeEditorPane?.getControl();

                if (editorControl && isReplEditorControl(editorControl) && editorControl.notebookEditor) {
                    if (editorControl.notebookEditor.getLength() === 0) {
                        return;
                    }

                    const len = editorControl.notebookEditor.getLength();
                    editorControl.notebookEditor.revealCellRangeInView({ start: len - 1, end: len });
                }
            });
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'interactive.input.focus',
                title: localize2('interactive.input.focus', 'Focus Input Editor'),
                category: interactiveWindowCategory,
                menu: { id: MenuId.CommandPalette, when: InteractiveWindowOpen }
            });
        }

        async run(accessor: ServicesAccessor): Promise<void> {
            const editorService = accessor.get(IEditorService);
            const editorControl = editorService.activeEditorPane?.getControl();

            if (editorControl && isReplEditorControl(editorControl) && editorControl.notebookEditor) {
                editorService.activeEditorPane?.focus();
            } else {
                // find and open the most recent interactive window
                const openEditors = editorService.getEditors(EditorsOrder.MOST_RECENTLY_ACTIVE);
                const interactiveWindow = Iterable.find(openEditors, (identifier) => {
                    return identifier.editor.typeId === InteractiveEditorInput.ID;
                });
                if (interactiveWindow) {
                    const editorInput = interactiveWindow.editor as InteractiveEditorInput;
                    const currentGroup = interactiveWindow.groupId;
                    const editor = await editorService.openEditor(editorInput, currentGroup);
                    const editorControl = editor?.getControl();

                    if (editorControl && isReplEditorControl(editorControl) && editorControl.notebookEditor) {
                        editorService.activeEditorPane?.focus();
                    }
                }
            }
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'interactive.history.focus',
                title: localize2('interactive.history.focus', 'Focus History'),
                category: interactiveWindowCategory,
                menu: {
                    id: MenuId.CommandPalette,
                    when: ContextKeyExpr.equals('activeEditor', 'workbench.editor.interactive')
                },
                keybinding: [
                    {
                        // On mac, require that the cursor is at the top of the input, to avoid stealing cmd+up to move the cursor to the top
                        when: ContextKeyExpr.and(
                            INTERACTIVE_INPUT_CURSOR_BOUNDARY.notEqualsTo('bottom'),
                            INTERACTIVE_INPUT_CURSOR_BOUNDARY.notEqualsTo('none')
                        ),
                        weight: KeybindingWeight.WorkbenchContrib + 5,
                        primary: KeyMod.CtrlCmd | KeyCode.UpArrow
                    },
                    {
                        when: ContextKeyExpr.or(IsWindowsContext, IsLinuxContext),
                        weight: KeybindingWeight.WorkbenchContrib,
                        primary: KeyMod.CtrlCmd | KeyCode.UpArrow
                    }
                ],
                precondition: ContextKeyExpr.and(IS_COMPOSITE_NOTEBOOK, NOTEBOOK_EDITOR_FOCUSED.negate())
            });
        }

        run(accessor: ServicesAccessor): Promise<void> {
            return asPromise(() => {
                const editorService = accessor.get(IEditorService);
                const editorControl = editorService.activeEditorPane?.getControl();

                if (editorControl && isReplEditorControl(editorControl) && editorControl.notebookEditor) {
                    editorControl.notebookEditor.focus();
                }
            });
        }
    }
);

registerColor(
    'interactive.activeCodeBorder',
    {
        dark: ifDefinedThenElse(peekViewBorder, peekViewBorder, '#007acc'),
        light: ifDefinedThenElse(peekViewBorder, peekViewBorder, '#007acc'),
        hcDark: contrastBorder,
        hcLight: contrastBorder
    },
    localize(
        'interactive.activeCodeBorder',
        'The border color for the current interactive code cell when the editor has focus.'
    )
);

registerColor(
    'interactive.inactiveCodeBorder',
    {
        //dark: theme.getColor(listInactiveSelectionBackground) ?? transparent(listInactiveSelectionBackground, 1),
        dark: ifDefinedThenElse(listInactiveSelectionBackground, listInactiveSelectionBackground, '#37373D'),
        light: ifDefinedThenElse(listInactiveSelectionBackground, listInactiveSelectionBackground, '#E4E6F1'),
        hcDark: PANEL_BORDER,
        hcLight: PANEL_BORDER
    },
    localize(
        'interactive.inactiveCodeBorder',
        'The border color for the current interactive code cell when the editor does not have focus.'
    )
);

Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerConfiguration({
    id: 'interactiveWindow',
    order: 100,
    type: 'object',
    properties: {
        [ReplEditorSettings.interactiveWindowAlwaysScrollOnNewCell]: {
            type: 'boolean',
            default: true,
            markdownDescription: localize(
                'interactiveWindow.alwaysScrollOnNewCell',
                'Automatically scroll the interactive window to show the output of the last statement executed. If this value is false, the window will only scroll if the last cell was already the one scrolled to.'
            )
        },
        [NotebookSetting.InteractiveWindowPromptToSave]: {
            type: 'boolean',
            default: false,
            markdownDescription: localize(
                'interactiveWindow.promptToSaveOnClose',
                'Prompt to save the interactive window when it is closed. Only new interactive windows will be affected by this setting change.'
            )
        },
        [ReplEditorSettings.executeWithShiftEnter]: {
            type: 'boolean',
            default: false,
            markdownDescription: localize(
                'interactiveWindow.executeWithShiftEnter',
                'Execute the Interactive Window (REPL) input box with shift+enter, so that enter can be used to create a newline.'
            ),
            tags: ['replExecute']
        },
        [ReplEditorSettings.showExecutionHint]: {
            type: 'boolean',
            default: true,
            markdownDescription: localize(
                'interactiveWindow.showExecutionHint',
                'Display a hint in the Interactive Window (REPL) input box to indicate how to execute code.'
            ),
            tags: ['replExecute']
        }
    }
});

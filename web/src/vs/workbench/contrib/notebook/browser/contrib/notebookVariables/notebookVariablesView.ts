/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ITreeContextMenuEvent } from '@vswork/ui/base/tree/tree.js';
import { RunOnceScheduler } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import type { FuzzyScore } from '@vswork/core/common/filters.js';
import { URI } from '@vswork/core/common/uri.js';
import { getFlatContextMenuActions } from '@vswork/platform/actions/browser/menuEntryActionViewItem.js';
import { IMenuService, MenuId } from '@vswork/platform/actions/common/actions.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { WorkbenchAsyncDataTree } from '@vswork/platform/list/browser/listService.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';

import { IViewPaneOptions, ViewPane } from '@/vs/workbench/browser/parts/views/viewPane.js';
import { IEditorCloseEvent, IEditorPane } from '@/vs/workbench/common/editor.js';
import { IViewDescriptorService } from '@/vs/workbench/common/views.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { NotebookTextModel } from '@/vs/workbench/contrib/notebook/common/model/notebookTextModel.js';
import { isCompositeNotebookEditorInput } from '@/vs/workbench/contrib/notebook/common/notebookEditorInput.js';
import {
    ICellExecutionStateChangedEvent,
    IExecutionStateChangedEvent,
    INotebookExecutionStateService
} from '@/vs/workbench/contrib/notebook/common/notebookExecutionStateService.js';
import { INotebookKernelService } from '@/vs/workbench/contrib/notebook/common/notebookKernelService.js';
import { getNotebookEditorFromEditorPane } from '@/vs/workbench/contrib/notebook/browser/notebookBrowser.js';
import {
    IEmptyScope,
    INotebookScope,
    INotebookVariableElement,
    NotebookVariableDataSource
} from '@/vs/workbench/contrib/notebook/browser/contrib/notebookVariables/notebookVariablesDataSource.js';
import {
    NOTEBOOK_TITLE,
    NotebookVariableAccessibilityProvider,
    NotebookVariableRenderer,
    NotebookVariablesDelegate,
    REPL_TITLE
} from '@/vs/workbench/contrib/notebook/browser/contrib/notebookVariables/notebookVariablesTree.js';

export type contextMenuArg = {
    source: string;
    name: string;
    type?: string;
    value?: string;
    expression?: string;
    language?: string;
    extensionId?: string;
};

export class NotebookVariablesView extends ViewPane {
    static readonly ID = 'notebookVariablesView';

    private tree:
        WorkbenchAsyncDataTree<INotebookScope | IEmptyScope, INotebookVariableElement, FuzzyScore> | undefined;
    private activeNotebook: NotebookTextModel | undefined;
    private readonly dataSource: NotebookVariableDataSource;
    private readonly accessibilityProvider: NotebookVariableAccessibilityProvider;

    private updateScheduler: RunOnceScheduler;

    constructor(
        options: IViewPaneOptions,
        @IEditorService private readonly editorService: IEditorService,
        @INotebookKernelService
        private readonly notebookKernelService: INotebookKernelService,
        @INotebookExecutionStateService
        private readonly notebookExecutionStateService: INotebookExecutionStateService,
        @IKeybindingService keybindingService: IKeybindingService,
        @IContextMenuService contextMenuService: IContextMenuService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IConfigurationService configurationService: IConfigurationService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IViewDescriptorService viewDescriptorService: IViewDescriptorService,
        @IOpenerService openerService: IOpenerService,
        @IQuickInputService protected quickInputService: IQuickInputService,
        @ICommandService protected commandService: ICommandService,
        @IThemeService themeService: IThemeService,
        @IHoverService hoverService: IHoverService,
        @IMenuService private readonly menuService: IMenuService
    ) {
        super(
            options,
            keybindingService,
            contextMenuService,
            configurationService,
            contextKeyService,
            viewDescriptorService,
            instantiationService,
            openerService,
            themeService,
            hoverService
        );

        this._register(this.editorService.onDidActiveEditorChange(() => this.handleActiveEditorChange()));
        this._register(this.notebookKernelService.onDidNotebookVariablesUpdate(this.handleVariablesChanged.bind(this)));
        this._register(
            this.notebookExecutionStateService.onDidChangeExecution(this.handleExecutionStateChange.bind(this))
        );
        this._register(this.editorService.onDidCloseEditor((e) => this.handleCloseEditor(e)));

        this.accessibilityProvider = new NotebookVariableAccessibilityProvider();
        this.handleActiveEditorChange(false);

        this.dataSource = new NotebookVariableDataSource(this.notebookKernelService);
        this.updateScheduler = this._register(new RunOnceScheduler(() => this.tree?.updateChildren(), 100));
    }

    protected override renderBody(container: HTMLElement): void {
        super.renderBody(container);

        const renderer = this.instantiationService.createInstance(NotebookVariableRenderer);
        this.tree = this.instantiationService.createInstance(
            WorkbenchAsyncDataTree<INotebookScope | IEmptyScope, INotebookVariableElement, FuzzyScore>,
            'notebookVariablesTree',
            container,
            new NotebookVariablesDelegate(),
            [renderer],
            this.dataSource,
            {
                accessibilityProvider: this.accessibilityProvider,
                identityProvider: { getId: (e: INotebookVariableElement) => e.id }
            }
        );

        this.tree.layout();
        if (this.activeNotebook) {
            this.tree.setInput({ kind: 'root', notebook: this.activeNotebook })?.catch(onUnexpectedError);
        }

        this._register(this.tree.onContextMenu((e) => this.onContextMenu(e)));
    }

    private onContextMenu(e: ITreeContextMenuEvent<INotebookVariableElement>): void {
        if (!e.element) {
            return;
        }
        const element = e.element;

        const arg: contextMenuArg = {
            source: element.notebook.uri.toString(),
            name: element.name,
            value: element.value,
            type: element.type,
            expression: element.expression,
            language: element.language,
            extensionId: element.extensionId
        };

        const overlayedContext = this.contextKeyService.createOverlay([
            ['variableName', element.name],
            ['variableValue', element.value],
            ['variableType', element.type],
            ['variableInterfaces', element.interfaces],
            ['variableLanguage', element.language],
            ['variableExtensionId', element.extensionId]
        ]);
        const menuActions = this.menuService.getMenuActions(MenuId.NotebookVariablesContext, overlayedContext, {
            arg,
            shouldForwardArgs: true
        });
        const actions = getFlatContextMenuActions(menuActions);
        this.contextMenuService.showContextMenu({ getAnchor: () => e.anchor, getActions: () => actions });
    }

    override focus(): void {
        super.focus();
        this.tree?.domFocus();
    }

    protected override layoutBody(height: number, width: number): void {
        super.layoutBody(height, width);
        this.tree?.layout(height, width);
    }

    private setActiveNotebook(notebookDocument: NotebookTextModel, editor: IEditorPane, doUpdate = true) {
        this.activeNotebook = notebookDocument;

        if (isCompositeNotebookEditorInput(editor.input)) {
            this.updateTitle(REPL_TITLE.value);
            this.accessibilityProvider.updateWidgetAriaLabel(REPL_TITLE.value);
        } else {
            this.updateTitle(NOTEBOOK_TITLE.value);
            this.accessibilityProvider.updateWidgetAriaLabel(NOTEBOOK_TITLE.value);
        }

        if (doUpdate) {
            this.tree?.setInput({ kind: 'root', notebook: notebookDocument })?.catch(onUnexpectedError);
            this.updateScheduler.schedule();
        }
    }

    private getActiveNotebook() {
        const notebookEditor = this.editorService.activeEditorPane;
        const notebookDocument = getNotebookEditorFromEditorPane(notebookEditor)?.textModel;
        return notebookDocument && notebookEditor ? { notebookDocument, notebookEditor } : undefined;
    }

    private handleCloseEditor(e: IEditorCloseEvent) {
        if (e.editor.resource && e.editor.resource.toString() === this.activeNotebook?.uri.toString()) {
            this.tree?.setInput({ kind: 'empty' })?.catch(onUnexpectedError);
            this.updateScheduler.schedule();
        }
    }

    private handleActiveEditorChange(doUpdate = true) {
        const found = this.getActiveNotebook();
        if (found && found.notebookDocument !== this.activeNotebook) {
            this.setActiveNotebook(found.notebookDocument, found.notebookEditor, doUpdate);
        }
    }

    private handleExecutionStateChange(event: ICellExecutionStateChangedEvent | IExecutionStateChangedEvent) {
        if (this.activeNotebook && event.affectsNotebook(this.activeNotebook.uri)) {
            // new execution state means either new variables or the kernel is busy so we shouldn't ask
            this.dataSource.cancel();

            // changed === undefined -> excecution ended
            if (event.changed === undefined) {
                this.updateScheduler.schedule();
            } else {
                this.updateScheduler.cancel();
            }
        } else if (!this.getActiveNotebook()) {
            // check if the updated variables are for a visible notebook
            this.editorService.visibleEditorPanes.forEach((editor) => {
                const notebookDocument = getNotebookEditorFromEditorPane(editor)?.textModel;
                if (notebookDocument && event.affectsNotebook(notebookDocument.uri)) {
                    this.setActiveNotebook(notebookDocument, editor);
                }
            });
        }
    }

    private handleVariablesChanged(notebookUri: URI) {
        if (this.activeNotebook && notebookUri.toString() === this.activeNotebook.uri.toString()) {
            this.updateScheduler.schedule();
        } else if (!this.getActiveNotebook()) {
            // check if the updated variables are for a visible notebook
            this.editorService.visibleEditorPanes.forEach((editor) => {
                const notebookDocument = getNotebookEditorFromEditorPane(editor)?.textModel;
                if (notebookDocument && notebookDocument.uri.toString() === notebookUri.toString()) {
                    this.setActiveNotebook(notebookDocument, editor);
                }
            });
        }
    }
}

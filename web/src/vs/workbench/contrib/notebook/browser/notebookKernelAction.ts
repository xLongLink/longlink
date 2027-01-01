/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize, localize2 } from '@/vs/nls.js';
import { Action2, MenuId, registerAction2 } from '@/vs/platform/actions/common/actions.js';
import { ContextKeyExpr } from '@/vs/platform/contextkey/common/contextkey.js';
import { ExtensionIdentifier } from '@/vs/platform/extensions/common/extensions.js';
import { IInstantiationService, ServicesAccessor } from '@/vs/platform/instantiation/common/instantiation.js';
import {
    NOTEBOOK_ACTIONS_CATEGORY,
    SELECT_KERNEL_ID
} from '@/vs/workbench/contrib/notebook/browser/controller/coreActions.js';
import {
    getNotebookEditorFromEditorPane,
    INotebookEditor
} from '@/vs/workbench/contrib/notebook/browser/notebookBrowser.js';
import { selectKernelIcon } from '@/vs/workbench/contrib/notebook/browser/notebookIcons.js';
import {
    KernelPickerMRUStrategy,
    KernelQuickPickContext
} from '@/vs/workbench/contrib/notebook/browser/viewParts/notebookKernelQuickPickStrategy.js';
import {
    NOTEBOOK_IS_ACTIVE_EDITOR,
    NOTEBOOK_KERNEL_COUNT
} from '@/vs/workbench/contrib/notebook/common/notebookContextKeys.js';
import {
    INotebookKernel,
    INotebookKernelService
} from '@/vs/workbench/contrib/notebook/common/notebookKernelService.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';

function getEditorFromContext(
    editorService: IEditorService,
    context?: KernelQuickPickContext
): INotebookEditor | undefined {
    let editor: INotebookEditor | undefined;
    if (context !== undefined && 'notebookEditorId' in context) {
        const editorId = context.notebookEditorId;
        const matchingEditor = editorService.visibleEditorPanes.find((editorPane) => {
            const notebookEditor = getNotebookEditorFromEditorPane(editorPane);
            return notebookEditor?.getId() === editorId;
        });
        editor = getNotebookEditorFromEditorPane(matchingEditor);
    } else if (context !== undefined && 'notebookEditor' in context) {
        editor = context?.notebookEditor;
    } else {
        editor = getNotebookEditorFromEditorPane(editorService.activeEditorPane);
    }

    return editor;
}

function shouldSkip(
    selected: INotebookKernel | undefined,
    controllerId: string | undefined,
    extensionId: string | undefined,
    context: KernelQuickPickContext | undefined
): boolean {
    return !!(
        selected &&
        ((context && 'skipIfAlreadySelected' in context && context.skipIfAlreadySelected) ||
            // target kernel is already selected
            (controllerId &&
                selected.id === controllerId &&
                ExtensionIdentifier.equals(selected.extension, extensionId)))
    );
}

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: SELECT_KERNEL_ID,
                category: NOTEBOOK_ACTIONS_CATEGORY,
                title: localize2('notebookActions.selectKernel', 'Select Notebook Kernel'),
                icon: selectKernelIcon,
                f1: true,
                precondition: NOTEBOOK_IS_ACTIVE_EDITOR,
                menu: [
                    {
                        id: MenuId.EditorTitle,
                        when: ContextKeyExpr.and(
                            NOTEBOOK_IS_ACTIVE_EDITOR,
                            ContextKeyExpr.notEquals('config.notebook.globalToolbar', true)
                        ),
                        group: 'navigation',
                        order: -10
                    },
                    {
                        id: MenuId.NotebookToolbar,
                        when: ContextKeyExpr.equals('config.notebook.globalToolbar', true),
                        group: 'status',
                        order: -10
                    },
                    {
                        id: MenuId.InteractiveToolbar,
                        when: NOTEBOOK_KERNEL_COUNT.notEqualsTo(0),
                        group: 'status',
                        order: -10
                    }
                ],
                metadata: {
                    description: localize('notebookActions.selectKernel.args', 'Notebook Kernel Args'),
                    args: [
                        {
                            name: 'kernelInfo',
                            description: 'The kernel info',
                            schema: {
                                type: 'object',
                                required: ['id', 'extension'],
                                properties: {
                                    id: { type: 'string' },
                                    extension: { type: 'string' },
                                    notebookEditorId: { type: 'string' }
                                }
                            }
                        }
                    ]
                }
            });
        }

        async run(accessor: ServicesAccessor, context?: KernelQuickPickContext): Promise<boolean> {
            const instantiationService = accessor.get(IInstantiationService);
            const editorService = accessor.get(IEditorService);

            const editor = getEditorFromContext(editorService, context);

            if (!editor || !editor.hasModel()) {
                return false;
            }

            let controllerId = context && 'id' in context ? context.id : undefined;
            let extensionId = context && 'extension' in context ? context.extension : undefined;

            if (controllerId && (typeof controllerId !== 'string' || typeof extensionId !== 'string')) {
                // validate context: id & extension MUST be strings
                controllerId = undefined;
                extensionId = undefined;
            }

            const notebook = editor.textModel;
            const notebookKernelService = accessor.get(INotebookKernelService);
            const { selected } = notebookKernelService.getMatchingKernel(notebook);

            if (shouldSkip(selected, controllerId, extensionId, context)) {
                return true;
            }

            const wantedKernelId = controllerId ? `${extensionId}/${controllerId}` : undefined;
            const strategy = instantiationService.createInstance(KernelPickerMRUStrategy);
            return strategy.showQuickPick(editor, wantedKernelId);
        }
    }
);

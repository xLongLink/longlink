/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@/vs/base/common/cancellation.js';
import { localize } from '@/vs/nls.js';
import {
    Extensions as ConfigurationExtensions,
    IConfigurationRegistry
} from '@/vs/platform/configuration/common/configurationRegistry.js';
import { IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';
import { Registry } from '@/vs/platform/registry/common/platform.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { IEditorPane } from '@/vs/workbench/common/editor.js';
import { IOutline, IOutlineCreator, IOutlineService, OutlineTarget } from '@/vs/workbench/services/outline/browser/outline.js';
import { NotebookSetting } from '@/vs/workbench/contrib/notebook/common/notebookCommon.js';
import { INotebookEditorPane } from '@/vs/workbench/contrib/notebook/browser/notebookBrowser.js';
import { NotebookEditor } from '@/ui/features/notebook/notebookEditor.js';
import { OutlineEntry } from '@/vs/workbench/contrib/notebook/browser/viewModel/OutlineEntry.js';
import { NotebookCellOutline } from '@/ui/features/notebook/contrib/outline/notebookOutline.js';

export class NotebookOutlineCreator implements IOutlineCreator<NotebookEditor, OutlineEntry> {
    static readonly ID = 'workbench.contrib.notebookOutlineCreator';

    readonly dispose: () => void;

    constructor(
        @IOutlineService outlineService: IOutlineService,
        @IInstantiationService
        private readonly _instantiationService: IInstantiationService
    ) {
        const reg = outlineService.registerOutlineCreator(this);
        this.dispose = () => reg.dispose();
    }

    matches(candidate: IEditorPane): candidate is NotebookEditor {
        return candidate.getId() === NotebookEditor.ID;
    }

    async createOutline(
        editor: INotebookEditorPane,
        target: OutlineTarget,
        cancelToken: CancellationToken
    ): Promise<IOutline<OutlineEntry> | undefined> {
        const outline = this._instantiationService.createInstance(NotebookCellOutline, editor, target);
        if (target === OutlineTarget.QuickPick) {
            // The quickpick creates the outline on demand
            // so we need to ensure the symbols are pre-cached before the entries are syncronously requested
            await outline.doComputeSymbols(cancelToken);
        }
        return outline;
    }
}

registerWorkbenchContribution2(NotebookOutlineCreator.ID, NotebookOutlineCreator, WorkbenchPhase.Eventually);

Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerConfiguration({
    id: 'notebook',
    order: 100,
    type: 'object',
    properties: {
        [NotebookSetting.outlineShowMarkdownHeadersOnly]: {
            type: 'boolean',
            default: true,
            markdownDescription: localize(
                'outline.showMarkdownHeadersOnly',
                'When enabled, notebook outline will show only markdown cells containing a header.'
            )
        },
        [NotebookSetting.outlineShowCodeCells]: {
            type: 'boolean',
            default: false,
            markdownDescription: localize('outline.showCodeCells', 'When enabled, notebook outline shows code cells.')
        },
        [NotebookSetting.outlineShowCodeCellSymbols]: {
            type: 'boolean',
            default: true,
            markdownDescription: localize(
                'outline.showCodeCellSymbols',
                'When enabled, notebook outline shows code cell symbols. Relies on `#notebook.outline.showCodeCells#` being enabled.'
            )
        },
        [NotebookSetting.breadcrumbsShowCodeCells]: {
            type: 'boolean',
            default: true,
            markdownDescription: localize(
                'breadcrumbs.showCodeCells',
                'When enabled, notebook breadcrumbs contain code cells.'
            )
        },
        [NotebookSetting.gotoSymbolsAllSymbols]: {
            type: 'boolean',
            default: true,
            markdownDescription: localize(
                'notebook.gotoSymbols.showAllSymbols',
                'When enabled, the Go to Symbol Quick Pick will display full code symbols from the notebook, as well as Markdown headers.'
            )
        }
    }
});

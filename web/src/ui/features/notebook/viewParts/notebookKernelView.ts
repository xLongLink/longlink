/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ActionViewItem, IActionViewItemOptions } from '@/ui/base/actionbar/actionViewItems.js';
import { Action, IAction } from '@/vs/base/common/actions.js';
import { Event } from '@/vs/base/common/event.js';
import { ThemeIcon } from '@/vs/base/common/themables.js';
import { IContextKeyService } from '@/vs/platform/contextkey/common/contextkey.js';

import { NotebookTextModel } from '@/vs/workbench/contrib/notebook/common/model/notebookTextModel.js';
import { INotebookKernelHistoryService, INotebookKernelService } from '@/vs/workbench/contrib/notebook/common/notebookKernelService.js';
import { INotebookEditor } from '@/vs/workbench/contrib/notebook/browser/notebookBrowser.js';
import { selectKernelIcon } from '@/vs/workbench/contrib/notebook/browser/notebookIcons.js';
import { KernelPickerMRUStrategy } from '@/vs/workbench/contrib/notebook/browser/viewParts/notebookKernelQuickPickStrategy.js';

export class NotebooKernelActionViewItem extends ActionViewItem {
    private _kernelLabel?: HTMLAnchorElement;

    constructor(
        actualAction: IAction,
        private readonly _editor:
            | {
                  onDidChangeModel: Event<void>;
                  textModel: NotebookTextModel | undefined;
                  scopedContextKeyService?: IContextKeyService;
              }
            | INotebookEditor,
        options: IActionViewItemOptions,
        @INotebookKernelService
        private readonly _notebookKernelService: INotebookKernelService,
        @INotebookKernelHistoryService
        private readonly _notebookKernelHistoryService: INotebookKernelHistoryService
    ) {
        const action = new Action('fakeAction', undefined, ThemeIcon.asClassName(selectKernelIcon), true, (event) =>
            actualAction.run(event)
        );
        super(undefined, action, { ...options, label: false, icon: true });
        this._register(action);
        this._register(_editor.onDidChangeModel(this._update.bind(this)));
        this._register(_notebookKernelService.onDidAddKernel(this._update.bind(this)));
        this._register(_notebookKernelService.onDidRemoveKernel(this._update.bind(this)));
        this._register(_notebookKernelService.onDidChangeNotebookAffinity(this._update.bind(this)));
        this._register(_notebookKernelService.onDidChangeSelectedNotebooks(this._update.bind(this)));
        this._register(_notebookKernelService.onDidChangeSourceActions(this._update.bind(this)));
        this._register(_notebookKernelService.onDidChangeKernelDetectionTasks(this._update.bind(this)));
    }

    override render(container: HTMLElement): void {
        this._update();
        super.render(container);
        container.classList.add('kernel-action-view-item');
        this._kernelLabel = document.createElement('a');
        container.appendChild(this._kernelLabel);
        this.updateLabel();
    }

    protected override updateLabel() {
        if (this._kernelLabel) {
            this._kernelLabel.classList.add('kernel-label');
            this._kernelLabel.innerText = this._action.label;
        }
    }

    protected _update(): void {
        const notebook = this._editor.textModel;

        if (!notebook) {
            this._resetAction();
            return;
        }

        KernelPickerMRUStrategy.updateKernelStatusAction(
            notebook,
            this._action,
            this._notebookKernelService,
            this._notebookKernelHistoryService
        );

        this.updateClass();
    }

    private _resetAction(): void {
        this._action.enabled = false;
        this._action.label = '';
        this._action.class = '';
    }
}

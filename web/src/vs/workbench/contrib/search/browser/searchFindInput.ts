/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IContextViewProvider } from '@vswork/ui/base/contextview/contextview.js';
import { IFindInputOptions } from '@vswork/ui/base/findinput/findInput.js';
import { Emitter } from '@vswork/core/common/event.js';
import * as nls from '@vswork/core/nls.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { ContextScopedFindInput } from '@vswork/platform/history/browser/contextScopedHistoryWidget.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';

import { NotebookFindFilters } from '@/vs/workbench/contrib/notebook/browser/contrib/find/findFilters.js';
import { NotebookFindInputFilterButton } from '@/vs/workbench/contrib/notebook/browser/contrib/find/notebookFindReplaceWidget.js';

export class SearchFindInput extends ContextScopedFindInput {
    private _findFilter: NotebookFindInputFilterButton;
    private _filterChecked: boolean = false;
    private readonly _onDidChangeAIToggle = this._register(new Emitter<boolean>());
    public readonly onDidChangeAIToggle = this._onDidChangeAIToggle.event;

    constructor(
        container: HTMLElement | null,
        contextViewProvider: IContextViewProvider,
        options: IFindInputOptions,
        contextKeyService: IContextKeyService,
        readonly contextMenuService: IContextMenuService,
        readonly instantiationService: IInstantiationService,
        readonly filters: NotebookFindFilters,
        filterStartVisiblitity: boolean
    ) {
        super(container, contextViewProvider, options, contextKeyService);
        this._findFilter = this._register(
            new NotebookFindInputFilterButton(
                filters,
                contextMenuService,
                instantiationService,
                options,
                nls.localize('searchFindInputNotebookFilter.label', 'Notebook Find Filters')
            )
        );

        this._updatePadding();

        this.controls.appendChild(this._findFilter.container);
        this._findFilter.container.classList.add('monaco-custom-toggle');
        this.filterVisible = filterStartVisiblitity;
    }

    private _updatePadding() {
        this.inputBox.paddingRight =
            (this.caseSensitive?.visible ? this.caseSensitive.width() : 0) +
            (this.wholeWords?.visible ? this.wholeWords.width() : 0) +
            (this.regex?.visible ? this.regex.width() : 0) +
            (this._findFilter.visible ? this._findFilter.width() : 0);
    }

    set filterVisible(visible: boolean) {
        this._findFilter.visible = visible;
        this.updateFilterStyles();
        this._updatePadding();
    }

    override setEnabled(enabled: boolean) {
        super.setEnabled(enabled);
        if (enabled && (!this._filterChecked || !this._findFilter.visible)) {
            this.regex?.enable();
        } else {
            this.regex?.disable();
        }
    }

    updateFilterStyles() {
        // filter is checked if it's in a non-default state
        this._filterChecked =
            !this.filters.markupInput ||
            !this.filters.markupPreview ||
            !this.filters.codeInput ||
            !this.filters.codeOutput;

        // TODO: find a way to express that searching notebook output and markdown preview don't support regex.
        this._findFilter.applyStyles(this._filterChecked);
    }
}

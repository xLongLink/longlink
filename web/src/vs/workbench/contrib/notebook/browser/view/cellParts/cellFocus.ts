/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DOM from '@vswork/core/browser/dom.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';

import { INotebookEditor } from '../../notebookBrowser.js';
import { CodeCellViewModel } from '../../viewModel/codeCellViewModel.js';
import { CellContentPart } from '../cellPart.js';

export class CellFocusPart extends CellContentPart {
    constructor(
        containerElement: HTMLElement,
        focusSinkElement: HTMLElement | undefined,
        notebookEditor: INotebookEditor
    ) {
        super();

        this._register(
            DOM.addDisposableListener(
                containerElement,
                DOM.EventType.FOCUS,
                () => {
                    if (this.currentCell) {
                        notebookEditor.focusElement(this.currentCell);
                    }
                },
                true
            )
        );

        if (focusSinkElement) {
            this._register(
                DOM.addDisposableListener(focusSinkElement, DOM.EventType.FOCUS, () => {
                    if (this.currentCell && (this.currentCell as CodeCellViewModel).outputsViewModels.length) {
                        notebookEditor.focusNotebookCell(this.currentCell, 'output')?.catch(onUnexpectedError);
                    }
                })
            );
        }
    }
}

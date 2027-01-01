/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '@vswork/core/browser/dom.js';
import { IListVirtualDelegate } from '@vswork/ui/base/list/list.js';
import { IListAccessibilityProvider } from '@vswork/ui/base/list/listWidget.js';
import { ITreeNode, ITreeRenderer } from '@vswork/ui/base/tree/tree.js';
import { FuzzyScore } from '@vswork/core/common/filters.js';
import { observableValue } from '@vswork/core/common/observable.js';
import { ILocalizedString, localize, localize2 } from '@vswork/core/nls.js';
import { WorkbenchObjectTree } from '@vswork/platform/list/browser/listService.js';

import { INotebookVariableElement } from '@/vs/workbench/contrib/notebook/browser/contrib/notebookVariables/notebookVariablesDataSource.js';

const $ = dom.$;
const MAX_VALUE_RENDER_LENGTH_IN_VIEWLET = 1024;

export const NOTEBOOK_TITLE: ILocalizedString = localize2('notebook.notebookVariables', 'Notebook Variables');
export const REPL_TITLE: ILocalizedString = localize2('notebook.ReplVariables', 'REPL Variables');

export class NotebookVariablesTree extends WorkbenchObjectTree<INotebookVariableElement> {}

export class NotebookVariablesDelegate implements IListVirtualDelegate<INotebookVariableElement> {
    getHeight(_element: INotebookVariableElement): number {
        return 22;
    }

    getTemplateId(_element: INotebookVariableElement): string {
        return NotebookVariableRenderer.ID;
    }
}

export interface IVariableTemplateData {
    expression: HTMLElement;
    name: HTMLSpanElement;
    value: HTMLSpanElement;
}

export class NotebookVariableRenderer implements ITreeRenderer<
    INotebookVariableElement,
    FuzzyScore,
    IVariableTemplateData
> {
    static readonly ID = 'variableElement';

    get templateId(): string {
        return NotebookVariableRenderer.ID;
    }

    renderTemplate(container: HTMLElement): IVariableTemplateData {
        const expression = dom.append(container, $('.expression'));
        const name = dom.append(expression, $('span.name'));
        const value = dom.append(expression, $('span.value'));

        const template: IVariableTemplateData = { expression, name, value };

        return template;
    }

    renderElement(
        element: ITreeNode<INotebookVariableElement, FuzzyScore>,
        _index: number,
        data: IVariableTemplateData
    ): void {
        const text = element.element.value.trim() !== '' ? `${element.element.name}:` : element.element.name;
        data.name.textContent = text;
        data.name.title = element.element.type ?? '';
        data.value.textContent = ` ${element.element.value.slice(0, MAX_VALUE_RENDER_LENGTH_IN_VIEWLET)}`;
    }

    disposeTemplate(): void {}
}

export class NotebookVariableAccessibilityProvider implements IListAccessibilityProvider<INotebookVariableElement> {
    private _widgetAriaLabel = observableValue('widgetAriaLabel', NOTEBOOK_TITLE.value);

    getWidgetAriaLabel() {
        return this._widgetAriaLabel;
    }

    updateWidgetAriaLabel(label: string): void {
        this._widgetAriaLabel.set(label, undefined);
    }

    getAriaLabel(element: INotebookVariableElement): string {
        return localize('notebookVariableAriaLabel', 'Variable {0}, value {1}', element.name, element.value);
    }
}

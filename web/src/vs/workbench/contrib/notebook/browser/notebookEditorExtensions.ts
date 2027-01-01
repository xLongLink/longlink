/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BrandedService } from '@vswork/platform/instantiation/common/instantiation.js';

import {
    INotebookEditor,
    INotebookEditorContribution,
    INotebookEditorContributionCtor,
    INotebookEditorContributionDescription
} from '@/vs/workbench/contrib/notebook/browser/notebookBrowser.js';

class EditorContributionRegistry {
    public static readonly INSTANCE = new EditorContributionRegistry();
    private readonly editorContributions: INotebookEditorContributionDescription[];

    constructor() {
        this.editorContributions = [];
    }

    public registerEditorContribution<Services extends BrandedService[]>(
        id: string,
        ctor: { new (editor: INotebookEditor, ...services: Services): INotebookEditorContribution }
    ): void {
        this.editorContributions.push({ id, ctor: ctor as INotebookEditorContributionCtor });
    }

    public getEditorContributions(): INotebookEditorContributionDescription[] {
        return this.editorContributions.slice(0);
    }
}

export function registerNotebookContribution<Services extends BrandedService[]>(
    id: string,
    ctor: { new (editor: INotebookEditor, ...services: Services): INotebookEditorContribution }
): void {
    EditorContributionRegistry.INSTANCE.registerEditorContribution(id, ctor);
}

export const NotebookEditorExtensionsRegistry = {
    getEditorContributions(): INotebookEditorContributionDescription[] {
        return EditorContributionRegistry.INSTANCE.getEditorContributions();
    },

    getSomeEditorContributions(ids: string[]): INotebookEditorContributionDescription[] {
        return EditorContributionRegistry.INSTANCE.getEditorContributions().filter((c) => ids.indexOf(c.id) >= 0);
    }
};

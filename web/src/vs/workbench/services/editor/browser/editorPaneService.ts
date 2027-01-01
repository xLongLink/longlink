/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';

import { EditorPaneDescriptor } from '@/vs/workbench/browser/editor.js';
import { IEditorPaneService } from '@/vs/workbench/services/editor/common/editorPaneService.js';

export class EditorPaneService implements IEditorPaneService {
    declare readonly _serviceBrand: undefined;

    readonly onWillInstantiateEditorPane = EditorPaneDescriptor.onWillInstantiateEditorPane;

    didInstantiateEditorPane(typeId: string): boolean {
        return EditorPaneDescriptor.didInstantiateEditorPane(typeId);
    }
}

registerSingleton(IEditorPaneService, EditorPaneService, InstantiationType.Delayed);

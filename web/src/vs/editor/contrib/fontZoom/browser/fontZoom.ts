/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as nls from '@vswork/core/nls.js';

import { ICodeEditor } from '@/vs/editor/browser/editorBrowser.js';
import { EditorAction, registerEditorAction, ServicesAccessor } from '@/vs/editor/browser/editorExtensions.js';
import { EditorZoom } from '@/vs/editor/common/config/editorZoom.js';

class EditorFontZoomIn extends EditorAction {
    constructor() {
        super({
            id: 'editor.action.fontZoomIn',
            label: nls.localize2('EditorFontZoomIn.label', 'Increase Editor Font Size'),
            precondition: undefined
        });
    }

    public run(_accessor: ServicesAccessor, _editor: ICodeEditor): void {
        EditorZoom.setZoomLevel(EditorZoom.getZoomLevel() + 1);
    }
}

class EditorFontZoomOut extends EditorAction {
    constructor() {
        super({
            id: 'editor.action.fontZoomOut',
            label: nls.localize2('EditorFontZoomOut.label', 'Decrease Editor Font Size'),
            precondition: undefined
        });
    }

    public run(_accessor: ServicesAccessor, _editor: ICodeEditor): void {
        EditorZoom.setZoomLevel(EditorZoom.getZoomLevel() - 1);
    }
}

class EditorFontZoomReset extends EditorAction {
    constructor() {
        super({
            id: 'editor.action.fontZoomReset',
            label: nls.localize2('EditorFontZoomReset.label', 'Reset Editor Font Size'),
            precondition: undefined
        });
    }

    public run(_accessor: ServicesAccessor, _editor: ICodeEditor): void {
        EditorZoom.setZoomLevel(0);
    }
}

registerEditorAction(EditorFontZoomIn);
registerEditorAction(EditorFontZoomOut);
registerEditorAction(EditorFontZoomReset);

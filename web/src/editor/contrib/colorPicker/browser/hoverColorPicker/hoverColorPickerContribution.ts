/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@/base/common/lifecycle.js';

import { ICodeEditor, IEditorMouseEvent } from '@/editor/browser/editorBrowser.js';
import { EditorOption } from '@/editor/common/config/editorOptions.js';
import { Range } from '@/editor/common/core/range.js';
import { IEditorContribution } from '@/editor/common/editorCommon.js';
import { ContentHoverController } from '@/editor/contrib/hover/browser/contentHoverController.js';
import { HoverStartMode, HoverStartSource } from '@/editor/contrib/hover/browser/hoverOperation.js';
import { isOnColorDecorator } from '@/ui/editor/colorPicker/hoverColorPicker/hoverColorPicker.js';

export class HoverColorPickerContribution extends Disposable implements IEditorContribution {
    public static readonly ID: string = 'editor.contrib.colorContribution';

    static readonly RECOMPUTE_TIME = 1000; // ms

    constructor(private readonly _editor: ICodeEditor) {
        super();
        this._register(_editor.onMouseDown((e) => this.onMouseDown(e)));
    }

    override dispose(): void {
        super.dispose();
    }

    private onMouseDown(mouseEvent: IEditorMouseEvent) {
        const colorDecoratorsActivatedOn = this._editor.getOption(EditorOption.colorDecoratorsActivatedOn);
        if (colorDecoratorsActivatedOn !== 'click' && colorDecoratorsActivatedOn !== 'clickAndHover') {
            return;
        }
        if (!isOnColorDecorator(mouseEvent)) {
            return;
        }
        const hoverController = this._editor.getContribution<ContentHoverController>(ContentHoverController.ID);
        if (!hoverController) {
            return;
        }
        if (hoverController.isColorPickerVisible) {
            return;
        }
        const targetRange = mouseEvent.target.range;
        if (!targetRange) {
            return;
        }
        const range = new Range(
            targetRange.startLineNumber,
            targetRange.startColumn + 1,
            targetRange.endLineNumber,
            targetRange.endColumn + 1
        );
        hoverController.showContentHover(range, HoverStartMode.Immediate, HoverStartSource.Click, false);
    }
}

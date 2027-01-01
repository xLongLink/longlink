/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '@/vs/editor/contrib/colorPicker/browser/colorPicker.css';
import * as dom from '@vswork/core/browser/dom.js';
import { PixelRatio } from '@vswork/core/browser/pixelRatio.js';
import { Widget } from '@vswork/ui/base/widget.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';

import { IEditorHoverColorPickerWidget } from '@/vs/editor/contrib/hover/browser/hoverTypes.js';
import { ColorPickerModel } from '@/vs/editor/contrib/colorPicker/browser/colorPickerModel.js';
import { ColorPickerWidgetType } from '@/vs/editor/contrib/colorPicker/browser/colorPickerParticipantUtils.js';
import { ColorPickerBody } from '@/vs/editor/contrib/colorPicker/browser/colorPickerParts/colorPickerBody.js';
import { ColorPickerHeader } from '@/vs/editor/contrib/colorPicker/browser/colorPickerParts/colorPickerHeader.js';

const $ = dom.$;

export class ColorPickerWidget extends Widget implements IEditorHoverColorPickerWidget {
    private static readonly ID = 'editor.contrib.colorPickerWidget';
    private readonly _domNode: HTMLElement;

    body: ColorPickerBody;
    header: ColorPickerHeader;

    constructor(
        container: Node,
        readonly model: ColorPickerModel,
        private pixelRatio: number,
        themeService: IThemeService,
        type: ColorPickerWidgetType
    ) {
        super();

        this._register(PixelRatio.getInstance(dom.getWindow(container)).onDidChange(() => this.layout()));

        this._domNode = $('.colorpicker-widget');
        container.appendChild(this._domNode);

        this.header = this._register(new ColorPickerHeader(this._domNode, this.model, themeService, type));
        this.body = this._register(new ColorPickerBody(this._domNode, this.model, this.pixelRatio, type));
    }

    getId(): string {
        return ColorPickerWidget.ID;
    }

    layout(): void {
        this.body.layout();
    }

    get domNode(): HTMLElement {
        return this._domNode;
    }
}

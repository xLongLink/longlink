/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Dimension } from '@vswork/core/browser/dom.js';
import { AsyncIterableProducer } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Color } from '@vswork/core/common/color.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';
import * as nls from '@vswork/core/nls.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';

import { ICodeEditor } from '@/vs/editor/browser/editorBrowser.js';
import { EditorOption } from '@/vs/editor/common/config/editorOptions.js';
import { Range } from '@/vs/editor/common/core/range.js';
import { DocumentColorProvider } from '@/vs/editor/common/languages.js';
import { IModelDecoration } from '@/vs/editor/common/model.js';
import { HoverStartSource } from '@/vs/editor/contrib/hover/browser/hoverOperation.js';
import {
    HoverAnchor,
    HoverAnchorType,
    IEditorHoverParticipant,
    IEditorHoverRenderContext,
    IHoverPart,
    IRenderedHoverPart,
    IRenderedHoverParts,
    RenderedHoverParts
} from '@/vs/editor/contrib/hover/browser/hoverTypes.js';
import { ColorDetector } from '@/vs/editor/contrib/colorPicker/browser/colorDetector.js';
import { ColorPickerModel } from '@/vs/editor/contrib/colorPicker/browser/colorPickerModel.js';
import {
    BaseColor,
    ColorPickerWidgetType,
    createColorHover,
    updateColorPresentations,
    updateEditorModel
} from '@/vs/editor/contrib/colorPicker/browser/colorPickerParticipantUtils.js';
import { ColorPickerWidget } from '@/vs/editor/contrib/colorPicker/browser/colorPickerWidget.js';

export class ColorHover implements IHoverPart, BaseColor {
    /**
     * Force the hover to always be rendered at this specific range,
     * even in the case of multiple hover parts.
     */
    public readonly forceShowAtRange: boolean = true;

    constructor(
        public readonly owner: IEditorHoverParticipant<ColorHover>,
        public readonly range: Range,
        public readonly model: ColorPickerModel,
        public readonly provider: DocumentColorProvider
    ) {}

    public isValidForHoverAnchor(anchor: HoverAnchor): boolean {
        return (
            anchor.type === HoverAnchorType.Range &&
            this.range.startColumn <= anchor.range.startColumn &&
            this.range.endColumn >= anchor.range.endColumn
        );
    }

    public static fromBaseColor(owner: IEditorHoverParticipant<ColorHover>, color: BaseColor): ColorHover {
        return new ColorHover(owner, color.range, color.model, color.provider);
    }
}

export class HoverColorPickerParticipant implements IEditorHoverParticipant<ColorHover> {
    public readonly hoverOrdinal: number = 2;

    private _colorPicker: ColorPickerWidget | undefined;
    private _colorPickerRange: Range | undefined;

    constructor(
        private readonly _editor: ICodeEditor,
        @IThemeService private readonly _themeService: IThemeService
    ) {}

    public computeSync(
        _anchor: HoverAnchor,
        _lineDecorations: IModelDecoration[],
        _source: HoverStartSource
    ): ColorHover[] {
        return [];
    }

    public computeAsync(
        anchor: HoverAnchor,
        lineDecorations: IModelDecoration[],
        source: HoverStartSource,
        _token: CancellationToken
    ): AsyncIterableProducer<ColorHover> {
        return AsyncIterableProducer.fromPromise(this._computeAsync(anchor, lineDecorations, source));
    }

    private async _computeAsync(
        _anchor: HoverAnchor,
        lineDecorations: IModelDecoration[],
        source: HoverStartSource
    ): Promise<ColorHover[]> {
        if (!this._editor.hasModel()) {
            return [];
        }
        if (!this._isValidRequest(source)) {
            return [];
        }
        const colorDetector = ColorDetector.get(this._editor);
        if (!colorDetector) {
            return [];
        }
        for (const d of lineDecorations) {
            if (!colorDetector.isColorDecoration(d)) {
                continue;
            }

            const colorData = colorDetector.getColorData(d.range.getStartPosition());
            if (colorData) {
                const colorHover = ColorHover.fromBaseColor(
                    this,
                    await createColorHover(this._editor.getModel(), colorData.colorInfo, colorData.provider)
                );
                return [colorHover];
            }
        }
        return [];
    }

    private _isValidRequest(source: HoverStartSource): boolean {
        const decoratorActivatedOn = this._editor.getOption(EditorOption.colorDecoratorsActivatedOn);
        switch (source) {
            case HoverStartSource.Mouse:
                return decoratorActivatedOn === 'hover' || decoratorActivatedOn === 'clickAndHover';
            case HoverStartSource.Click:
                return decoratorActivatedOn === 'click' || decoratorActivatedOn === 'clickAndHover';
            case HoverStartSource.Keyboard:
                return true;
        }
    }

    public renderHoverParts(
        context: IEditorHoverRenderContext,
        hoverParts: ColorHover[]
    ): IRenderedHoverParts<ColorHover> {
        const editor = this._editor;
        if (hoverParts.length === 0 || !editor.hasModel()) {
            return new RenderedHoverParts([]);
        }
        const minimumHeight = editor.getOption(EditorOption.lineHeight) + 8;
        context.setMinimumDimensions(new Dimension(302, minimumHeight));

        const disposables = new DisposableStore();
        const colorHover = hoverParts[0];
        const editorModel = editor.getModel();
        const model = colorHover.model;
        const colorPicker = disposables.add(
            new ColorPickerWidget(
                context.fragment,
                model,
                editor.getOption(EditorOption.pixelRatio),
                this._themeService,
                ColorPickerWidgetType.Hover
            )
        );
        this._colorPicker = colorPicker;
        this._colorPickerRange = colorHover.range;
        // A hover update can drop the picker without hiding the hover, and renders a replacement before disposing the old one
        disposables.add(
            toDisposable(() => {
                if (this._colorPicker === colorPicker) {
                    this._colorPicker = undefined;
                    this._colorPickerRange = undefined;
                }
            })
        );

        let editorUpdatedByColorPicker = false;
        let range = new Range(
            colorHover.range.startLineNumber,
            colorHover.range.startColumn,
            colorHover.range.endLineNumber,
            colorHover.range.endColumn
        );

        disposables.add(
            model.onColorFlushed(async (color: Color) => {
                await updateColorPresentations(editorModel, model, color, range, colorHover);
                editorUpdatedByColorPicker = true;
                range = updateEditorModel(editor, range, model);
                // The edits can move the color, and the picker can be hidden or replaced while presentations are computed
                if (this._colorPicker === colorPicker) {
                    this._colorPickerRange = range;
                }
            })
        );
        disposables.add(
            model.onDidChangeColor((color: Color) => {
                updateColorPresentations(editorModel, model, color, range, colorHover)?.catch(onUnexpectedError);
            })
        );
        disposables.add(
            editor.onDidChangeModelContent((_e) => {
                if (editorUpdatedByColorPicker) {
                    editorUpdatedByColorPicker = false;
                } else {
                    context.hide();
                    editor.focus();
                }
            })
        );
        const renderedHoverPart: IRenderedHoverPart<ColorHover> = {
            hoverPart: ColorHover.fromBaseColor(this, colorHover),
            hoverElement: this._colorPicker.domNode,
            dispose() {
                disposables.dispose();
            }
        };
        return new RenderedHoverParts([renderedHoverPart]);
    }

    public getAccessibleContent(_hoverPart: ColorHover): string {
        return nls.localize('hoverAccessibilityColorParticipant', 'There is a color picker here.');
    }

    public handleResize(): void {
        this._colorPicker?.layout();
    }

    public handleContentsChanged(): void {
        this._colorPicker?.layout();
    }

    public handleHide(): void {
        this._colorPicker?.dispose();
        this._colorPicker = undefined;
        this._colorPickerRange = undefined;
    }

    public isColorPickerVisible(): boolean {
        return !!this._colorPicker;
    }

    public getColorPickerRange(): Range | undefined {
        return this._colorPickerRange;
    }
}

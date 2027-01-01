/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Color } from '@vswork/core/common/color.js';
import { autorun, type IReader } from '@vswork/core/common/observable.js';

import { EditorOption } from '@/vs/editor/common/config/editorOptions.js';
import { editorRuler } from '@/vs/editor/common/core/editorColorRegistry.js';
import * as viewEvents from '@/vs/editor/common/viewEvents.js';
import { ViewContext } from '@/vs/editor/common/viewModel/viewContext.js';
import type { IObjectCollectionBufferEntry } from '@/vs/editor/browser/gpu/objectCollectionBuffer.js';
import type { RectangleRenderer, RectangleRendererEntrySpec } from '@/vs/editor/browser/gpu/rectangleRenderer.js';
import type { ViewGpuContext } from '@/vs/editor/browser/gpu/viewGpuContext.js';
import { RenderingContext, RestrictedRenderingContext } from '@/vs/editor/browser/view/renderingContext.js';
import { ViewPart } from '@/vs/editor/browser/view/viewPart.js';

/**
 * Rulers are vertical lines that appear at certain columns in the editor. There can be >= 0 rulers
 * at a time.
 */
export class RulersGpu extends ViewPart {
    private readonly _gpuShapes: IObjectCollectionBufferEntry<RectangleRendererEntrySpec>[] = [];

    constructor(
        context: ViewContext,
        private readonly _viewGpuContext: ViewGpuContext
    ) {
        super(context);
        this._register(autorun((reader) => this._updateEntries(reader)));
    }

    // --- begin event handlers

    public override onConfigurationChanged(_e: viewEvents.ViewConfigurationChangedEvent): boolean {
        this._updateEntries(undefined);
        return true;
    }

    // --- end event handlers

    public prepareRender(_ctx: RenderingContext): void {
        // Nothing to read
    }

    public render(_ctx: RestrictedRenderingContext): void {
        // Rendering is handled by RectangleRenderer
    }

    private _updateEntries(reader: IReader | undefined) {
        const options = this._context.configuration.options;
        const rulers = options.get(EditorOption.rulers);
        const typicalHalfwidthCharacterWidth = options.get(EditorOption.fontInfo).typicalHalfwidthCharacterWidth;
        const devicePixelRatio = this._viewGpuContext.devicePixelRatio.read(reader);
        for (let i = 0, len = rulers.length; i < len; i++) {
            const ruler = rulers[i];
            const shape = this._gpuShapes[i];
            const color = ruler.color
                ? Color.fromHex(ruler.color)
                : (this._context.theme.getColor(editorRuler) ?? Color.white);
            const rulerData: Parameters<RectangleRenderer['register']> = [
                ruler.column * typicalHalfwidthCharacterWidth * devicePixelRatio,
                0,
                Math.max(1, Math.ceil(devicePixelRatio)),
                Number.MAX_SAFE_INTEGER,
                color.rgba.r / 255,
                color.rgba.g / 255,
                color.rgba.b / 255,
                color.rgba.a
            ];
            if (!shape) {
                this._gpuShapes[i] = this._viewGpuContext.rectangleRenderer.register(...rulerData);
            } else {
                shape.setRaw(rulerData);
            }
        }
        while (this._gpuShapes.length > rulers.length) {
            this._gpuShapes.splice(-1, 1)[0].dispose();
        }
    }
}

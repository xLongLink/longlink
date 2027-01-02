/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ViewEventHandler } from '@/editor/common/viewEventHandler.js';
import type { ViewportData } from '@/editor/common/viewLayout/viewLinesViewportData.js';
import type { ViewContext } from '@/editor/common/viewModel/viewContext.js';
import type { ViewLineOptions } from '@/ui/editor/viewParts/viewLines/viewLineOptions.js';
import type { IGpuRenderStrategy } from '@/editor/browser/gpu/gpu.js';
import { GlyphRasterizer } from '@/editor/browser/gpu/raster/glyphRasterizer.js';
import type { ViewGpuContext } from '@/editor/browser/gpu/viewGpuContext.js';

export abstract class BaseRenderStrategy extends ViewEventHandler implements IGpuRenderStrategy {
    get glyphRasterizer() {
        return this._glyphRasterizer.value;
    }

    abstract type: string;
    abstract wgsl: string;
    abstract bindGroupEntries: GPUBindGroupEntry[];

    constructor(
        protected readonly _context: ViewContext,
        protected readonly _viewGpuContext: ViewGpuContext,
        protected readonly _device: GPUDevice,
        protected readonly _glyphRasterizer: { value: GlyphRasterizer }
    ) {
        super();

        this._context.addEventHandler(this);
    }

    abstract reset(): void;
    abstract update(viewportData: ViewportData, viewLineOptions: ViewLineOptions): number;
    abstract draw(pass: GPURenderPassEncoder, viewportData: ViewportData): void;
}

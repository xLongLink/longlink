/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '@/vs/editor/browser/viewParts/scrollDecoration/scrollDecoration.css';
import { createFastDomNode, FastDomNode } from '@vswork/core/browser/fastDomNode.js';

import { EditorOption, RenderMinimap } from '@/vs/editor/common/config/editorOptions.js';
import * as viewEvents from '@/vs/editor/common/viewEvents.js';
import { ViewContext } from '@/vs/editor/common/viewModel/viewContext.js';
import { RenderingContext, RestrictedRenderingContext } from '@/vs/editor/browser/view/renderingContext.js';
import { ViewPart } from '@/vs/editor/browser/view/viewPart.js';

export class ScrollDecorationViewPart extends ViewPart {
    private readonly _domNode: FastDomNode<HTMLElement>;
    private _scrollTop: number;
    private _width: number;
    private _shouldShow: boolean;
    private _useShadows: boolean;

    constructor(context: ViewContext) {
        super(context);

        this._scrollTop = 0;
        this._width = 0;
        this._updateWidth();
        this._shouldShow = false;
        const options = this._context.configuration.options;
        const scrollbar = options.get(EditorOption.scrollbar);
        this._useShadows = scrollbar.useShadows;
        this._domNode = createFastDomNode(document.createElement('div'));
        this._domNode.setAttribute('role', 'presentation');
        this._domNode.setAttribute('aria-hidden', 'true');
    }

    private _updateShouldShow(): boolean {
        const newShouldShow = this._useShadows && this._scrollTop > 0;
        if (this._shouldShow !== newShouldShow) {
            this._shouldShow = newShouldShow;
            return true;
        }
        return false;
    }

    public getDomNode(): FastDomNode<HTMLElement> {
        return this._domNode;
    }

    private _updateWidth(): void {
        const options = this._context.configuration.options;
        const layoutInfo = options.get(EditorOption.layoutInfo);

        if (
            layoutInfo.minimap.renderMinimap === RenderMinimap.None ||
            (layoutInfo.minimap.minimapWidth > 0 && layoutInfo.minimap.minimapLeft === 0)
        ) {
            this._width = layoutInfo.width;
        } else {
            this._width = layoutInfo.width - layoutInfo.verticalScrollbarWidth;
        }
    }

    // --- begin event handlers

    public override onConfigurationChanged(_e: viewEvents.ViewConfigurationChangedEvent): boolean {
        const options = this._context.configuration.options;
        const scrollbar = options.get(EditorOption.scrollbar);
        this._useShadows = scrollbar.useShadows;
        this._updateWidth();
        this._updateShouldShow();
        return true;
    }
    public override onScrollChanged(e: viewEvents.ViewScrollChangedEvent): boolean {
        this._scrollTop = e.scrollTop;
        return this._updateShouldShow();
    }

    // --- end event handlers

    public prepareRender(_ctx: RenderingContext): void {
        // Nothing to read
    }

    public render(_ctx: RestrictedRenderingContext): void {
        this._domNode.setWidth(this._width);
        this._domNode.setClassName(this._shouldShow ? 'scroll-decoration' : '');
    }
}

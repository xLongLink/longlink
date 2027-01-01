/* SPDX-License-Identifier: MIT */

import type { Side } from '@/ui/base/floating.js';
import { ResizableHTMLElement } from '@/ui/base/resizable/resizable.js';
import { suggestDetailsLayout, type SuggestLayoutInfo } from '@/ui/base/suggestDetailsLayout.js';
import * as dom from '@/vs/base/browser/dom.js';
import { onUnexpectedError } from '@/vs/base/common/errors.js';
import type { Event } from '@/vs/base/common/event.js';
import { Disposable } from '@/vs/base/common/lifecycle.js';

interface DetailsContent {
    readonly domNode: HTMLElement;
    readonly size: dom.Dimension;
    readonly onDidChangeContents: Event<unknown>;
    getLayoutInfo(): SuggestLayoutInfo;
    layout(width: number, height: number): void;
    clearContents(): void;
}

export abstract class SuggestDetailsPopup<T extends DetailsContent> extends Disposable {
    protected readonly resizable = this._register(new ResizableHTMLElement());
    private anchor?: DOMRect;
    private version = 0;
    private userSize?: dom.Dimension;
    private preferTop = true;
    private sides: readonly Side[] = [];
    protected position?: { top: number; left: number };

    constructor(readonly widget: T) {
        super();
        this.resizable.domNode.classList.add('suggest-details-container');
        this.resizable.domNode.appendChild(widget.domNode);
        this.resizable.enableSashes(false, true, true, false);

        let start: { top: number; left: number; size: dom.Dimension } | undefined;
        this._register(
            this.resizable.onDidWillResize(() => {
                this.version++;
                start = this.position && { ...this.position, size: this.resizable.size };
            })
        );
        this._register(
            this.resizable.onDidResize(({ dimension, north, west, done }) => {
                if (start && this.position) {
                    widget.layout(dimension.width, dimension.height);
                    if (north || west) {
                        this.position = {
                            top: start.top + (north ? start.size.height - dimension.height : 0),
                            left: start.left + (west ? start.size.width - dimension.width : 0)
                        };
                        this.applyPosition(this.position);
                    }
                }
                if (done) {
                    start = undefined;
                    this.userSize = dimension;
                }
            })
        );
        this._register(
            widget.onDidChangeContents(() => {
                if (this.anchor && !start) this.layout().catch(onUnexpectedError);
            })
        );
    }

    protected abstract getContainer(): HTMLElement | null;
    protected abstract applyPosition(position: { top: number; left: number }): void;
    protected abstract detach(): void;

    getDomNode(): HTMLElement {
        return this.resizable.domNode;
    }

    protected place(anchor: HTMLElement, sides: readonly Side[], preferTop: boolean): void {
        this.anchor = anchor.getBoundingClientRect();
        this.sides = sides;
        this.preferTop = preferTop;
        this.layout().catch(onUnexpectedError);
    }

    private async layout(): Promise<void> {
        if (!this.anchor) return;
        const version = ++this.version;
        const layout = await suggestDetailsLayout(
            this.anchor,
            this.userSize ?? this.widget.size,
            dom.getClientArea(this.getDomNode().ownerDocument.body),
            this.widget.getLayoutInfo(),
            this.sides,
            this.preferTop
        );
        if (version !== this.version) return;
        const origin = this.getContainer()?.getBoundingClientRect();
        this.position = { left: layout.left - (origin?.left ?? 0), top: layout.top - (origin?.top ?? 0) };
        this.applyPosition(this.position);
        this.resizable.enableSashes(!layout.alignTop, layout.right, layout.alignTop, !layout.right);
        this.resizable.minSize = new dom.Dimension(layout.minWidth, layout.minHeight);
        this.resizable.maxSize = new dom.Dimension(layout.maxWidth, layout.maxHeight);
        this.resizable.layout(layout.height, layout.width);
        this.widget.layout(layout.width, layout.height);
    }

    hide(sessionEnded = false): void {
        this.version++;
        this.anchor = undefined;
        this.position = undefined;
        this.resizable.clearSashHoverState();
        this.detach();
        if (sessionEnded) {
            this.userSize = undefined;
            this.widget.clearContents();
        }
    }

    override dispose(): void {
        this.hide();
        super.dispose();
    }
}

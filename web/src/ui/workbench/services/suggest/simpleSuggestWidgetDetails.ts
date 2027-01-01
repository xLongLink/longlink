/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { SuggestDetailsPopup } from '@/ui/base/suggestDetailsPopup.js';
import * as dom from '@/vs/base/browser/dom.js';
import { DomScrollableElement } from '@/ui/base/scrollbar/scrollableElement.js';
import { Codicon } from '@/vs/base/common/codicons.js';
import { Emitter, Event } from '@/vs/base/common/event.js';
import { MarkdownString } from '@/vs/base/common/htmlContent.js';
import { DisposableStore } from '@/vs/base/common/lifecycle.js';
import { ThemeIcon } from '@/vs/base/common/themables.js';
import * as nls from '@/vs/nls.js';
import { IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';
import { IMarkdownRendererService } from '@/vs/platform/markdown/browser/markdownRenderer.js';

import { SimpleCompletionItem } from '@/vs/workbench/services/suggest/browser/simpleCompletionItem.js';
import { ISimpleSuggestWidgetFontInfo } from '@/ui/workbench/services/suggest/simpleSuggestWidgetRenderer.js';

export function canExpandCompletionItem(item: SimpleCompletionItem | undefined): boolean {
    return (
        !!item &&
        Boolean(
            item.completion.documentation ||
            (item.completion.detail && item.completion.detail !== item.completion.label)
        )
    );
}

export const SuggestDetailsClassName = 'suggest-details';

export const enum SimpleSuggestDetailsPlacement {
    East = 'right',
    West = 'left',
    South = 'bottom',
    North = 'top'
}

export class SimpleSuggestDetailsWidget {
    readonly domNode: HTMLDivElement;

    private readonly _onDidClose = new Emitter<void>();
    readonly onDidClose: Event<void> = this._onDidClose.event;

    private readonly _onDidChangeContents = new Emitter<this>();
    readonly onDidChangeContents: Event<this> = this._onDidChangeContents.event;

    private readonly _close: HTMLElement;
    private readonly _scrollbar: DomScrollableElement;
    private readonly _body: HTMLElement;
    private readonly _header: HTMLElement;
    private readonly _type: HTMLElement;
    private readonly _docs: HTMLElement;
    private readonly _disposables = new DisposableStore();

    private readonly _renderDisposeable = this._disposables.add(new DisposableStore());
    private _borderWidth: number = 1;
    private _size = new dom.Dimension(330, 0);

    constructor(
        private readonly _getFontInfo: () => ISimpleSuggestWidgetFontInfo,
        onDidFontInfoChange: Event<void>,
        private readonly _getAdvancedExplainModeDetails: () => string | undefined,
        @IInstantiationService instaService: IInstantiationService,
        @IMarkdownRendererService
        private readonly markdownRendererService: IMarkdownRendererService
    ) {
        this.domNode = dom.$('.suggest-details');
        this.domNode.classList.add('no-docs');

        this._body = dom.$('.body');

        this._scrollbar = new DomScrollableElement(this._body, { alwaysConsumeMouseWheel: true });
        dom.append(this.domNode, this._scrollbar.getDomNode());
        this._disposables.add(this._scrollbar);

        this._header = dom.append(this._body, dom.$('.header'));
        this._close = dom.append(this._header, dom.$('span' + ThemeIcon.asCSSSelector(Codicon.close)));
        this._close.title = nls.localize('details.close', 'Close');
        this._close.role = 'button';
        this._close.tabIndex = -1;
        this._type = dom.append(this._header, dom.$('p.type'));

        this._docs = dom.append(this._body, dom.$('p.docs'));

        this._configureFont();

        this._disposables.add(onDidFontInfoChange(() => this._configureFont()));
    }

    private _configureFont(): void {
        const fontInfo = this._getFontInfo();
        const fontFamily = fontInfo.fontFamily;

        const fontSize = fontInfo.fontSize;
        const lineHeight = fontInfo.lineHeight;
        const fontWeight = fontInfo.fontWeight;
        const fontSizePx = `${fontSize}px`;
        const lineHeightPx = `${lineHeight}px`;

        this.domNode.style.fontSize = fontSizePx;
        this.domNode.style.lineHeight = `${lineHeight / fontSize}`;
        this.domNode.style.fontWeight = fontWeight;
        // this.domNode.style.fontFeatureSettings = fontInfo.fontFeatureSettings;
        this._type.style.fontFamily = fontFamily;
        this._close.style.height = lineHeightPx;
        this._close.style.width = lineHeightPx;
    }

    dispose(): void {
        this._disposables.dispose();
        this._onDidClose.dispose();
        this._onDidChangeContents.dispose();
    }

    getLayoutInfo() {
        const lineHeight = this._getFontInfo().lineHeight;
        const borderWidth = this._borderWidth;
        const borderHeight = borderWidth * 2;
        return { lineHeight, borderWidth, borderHeight, verticalPadding: 22, horizontalPadding: 14 };
    }

    renderLoading(): void {
        this._type.textContent = nls.localize('loading', 'Loading...');
        this._docs.textContent = '';
        this.domNode.classList.remove('no-docs', 'no-type');
        this.layout(this.size.width, this.getLayoutInfo().lineHeight * 2);
        this._onDidChangeContents.fire(this);
    }

    renderItem(item: SimpleCompletionItem, explainMode: boolean): void {
        this._renderDisposeable.clear();

        let { detail, documentation } = item.completion;

        let md = '';

        if (explainMode) {
            md += `score: ${item.score[0]}\n`;
            md += `prefix: ${item.word ?? '(no prefix)'}\n`;
            const vs = item.completion.replacementRange;
            md += `valueSelection: ${vs ? `[${vs[0]}, ${vs[1]}]` : 'undefined'}\n`;
            md += `index: ${item.idx}\n`;
            if (this._getAdvancedExplainModeDetails) {
                const advancedDetails = this._getAdvancedExplainModeDetails();
                if (advancedDetails) {
                    md += `${advancedDetails}\n`;
                }
            }
            detail = `Provider: ${item.completion.provider}`;
            documentation = new MarkdownString().appendCodeblock('empty', md);
        }

        const hasDetail = typeof detail === 'string' ? detail.trim().length > 0 : !!detail;
        const hasDocs =
            typeof documentation === 'string'
                ? documentation.trim().length > 0
                : !!(documentation && documentation.value?.trim().length > 0);

        const updateSize = () => {
            this.layout(this._size.width, this._type.clientHeight + this._docs.clientHeight);
            this._onDidChangeContents.fire(this);
        };

        if (!explainMode && (!canExpandCompletionItem(item) || (!hasDetail && !hasDocs))) {
            this.clearContents();
            return;
        }

        this.domNode.classList.remove('no-docs', 'no-type');

        // --- details

        if (hasDetail && detail) {
            const cappedDetail = detail.length > 100000 ? `${detail.substr(0, 100000)}…` : detail;
            this._type.textContent = cappedDetail;
            this._type.title = cappedDetail;
            dom.show(this._type);
            this._type.classList.toggle('auto-wrap', !/\r?\n^\s+/gim.test(cappedDetail));
        } else {
            dom.clearNode(this._type);
            this._type.title = '';
            dom.hide(this._type);
            this.domNode.classList.add('no-type');
        }

        // // --- documentation

        dom.clearNode(this._docs);
        if (hasDocs && typeof documentation === 'string') {
            this._docs.classList.remove('markdown-docs');
            this._docs.textContent = documentation;
        } else if (hasDocs && documentation && typeof documentation !== 'string') {
            this._docs.classList.add('markdown-docs');
            dom.clearNode(this._docs);
            const renderedContents = this.markdownRendererService.render(documentation, {
                asyncRenderCallback: () => {
                    updateSize();
                }
            });
            this._docs.appendChild(renderedContents.element);
            this._renderDisposeable.add(renderedContents);
        } else {
            this._docs.classList.remove('markdown-docs');
        }

        this.domNode.classList.toggle('detail-and-doc', hasDetail && hasDocs);

        this.domNode.style.userSelect = 'text';
        this.domNode.tabIndex = -1;

        this._close.onmousedown = (e) => {
            e.preventDefault();
            e.stopPropagation();
        };
        this._close.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            this._onDidClose.fire();
        };

        this._body.scrollTop = 0;

        updateSize();
    }

    clearContents() {
        this.domNode.classList.add('no-docs');
        this._type.textContent = '';
        this._docs.textContent = '';
    }

    get isEmpty(): boolean {
        return this.domNode.classList.contains('no-docs');
    }

    get size() {
        return this._size;
    }

    layout(width: number, height: number): void {
        const newSize = new dom.Dimension(width, height);
        if (!dom.Dimension.equals(newSize, this._size)) {
            this._size = newSize;
            dom.size(this.domNode, width, height);
        }
        this._scrollbar.scanDomNode();
    }

    scrollDown(much = 8): void {
        this._body.scrollTop += much;
    }

    scrollUp(much = 8): void {
        this._body.scrollTop -= much;
    }

    scrollTop(): void {
        this._body.scrollTop = 0;
    }

    scrollBottom(): void {
        this._body.scrollTop = this._body.scrollHeight;
    }

    pageDown(): void {
        this.scrollDown(80);
    }

    pageUp(): void {
        this.scrollUp(80);
    }

    set borderWidth(width: number) {
        this._borderWidth = width;
    }

    get borderWidth() {
        return this._borderWidth;
    }

    focus() {
        this.domNode.focus();
    }
}

export class SimpleSuggestDetailsOverlay extends SuggestDetailsPopup<SimpleSuggestDetailsWidget> {
    private readonly allowedSides: readonly SimpleSuggestDetailsPlacement[];

    constructor(
        widget: SimpleSuggestDetailsWidget,
        private readonly container: HTMLElement,
        preventPlacements?: readonly SimpleSuggestDetailsPlacement[]
    ) {
        super(widget);
        const sides = [
            SimpleSuggestDetailsPlacement.East,
            SimpleSuggestDetailsPlacement.South,
            SimpleSuggestDetailsPlacement.North,
            SimpleSuggestDetailsPlacement.West
        ];
        const allowed = sides.filter(side => !preventPlacements?.includes(side));
        this.allowedSides = allowed.length ? allowed : sides;
    }

    protected getContainer() {
        return this.container;
    }

    show(): void {
        const node = this.getDomNode();
        if (node.parentNode !== this.container) this.container.appendChild(node);
    }

    protected detach(): void {
        this.getDomNode().remove();
    }

    placeAtAnchor(anchor: HTMLElement): void {
        this.widget.layout(this.resizable.size.width, this.resizable.size.height);
        this.place(anchor, this.allowedSides, true);
    }

    protected applyPosition({ top, left }: { top: number; left: number }): void {
        const style = this.getDomNode().style;
        style.top = `${top}px`;
        style.left = `${left}px`;
        style.position = 'absolute';
    }
}

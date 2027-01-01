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
import { IMarkdownRendererService } from '@/vs/platform/markdown/browser/markdownRenderer.js';
import { isHighContrast } from '@/vs/platform/theme/common/theme.js';
import { IThemeService } from '@/vs/platform/theme/common/themeService.js';

import { ICodeEditor, IOverlayWidget, IOverlayWidgetPosition } from '@/vs/editor/browser/editorBrowser.js';
import { getEditorMarkdownSanitizerConfig } from '@/vs/editor/browser/editorMarkdownSanitizer.js';
import { EditorOption } from '@/vs/editor/common/config/editorOptions.js';
import { CompletionItem } from '@/vs/editor/contrib/suggest/browser/suggest.js';

export function canExpandCompletionItem(item: CompletionItem | undefined): boolean {
    return (
        !!item &&
        Boolean(
            item.completion.documentation ||
            (item.completion.detail && item.completion.detail !== item.completion.label)
        )
    );
}

export class SuggestDetailsWidget {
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

    private readonly _renderDisposeable = new DisposableStore();
    private _size = new dom.Dimension(330, 0);

    constructor(
        private readonly _editor: ICodeEditor,
        @IThemeService private readonly _themeService: IThemeService,
        @IMarkdownRendererService
        private readonly _markdownRendererService: IMarkdownRendererService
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
        this._close.ariaLabel = nls.localize('details.close', 'Close');
        this._close.role = 'button';
        this._close.tabIndex = -1;
        this._type = dom.append(this._header, dom.$('p.type'));

        this._docs = dom.append(this._body, dom.$('p.docs'));

        this._configureFont();

        this._disposables.add(
            this._editor.onDidChangeConfiguration((e) => {
                if (e.hasChanged(EditorOption.fontInfo)) {
                    this._configureFont();
                }
            })
        );
    }

    dispose(): void {
        this._disposables.dispose();
        this._renderDisposeable.dispose();
        this._onDidClose.dispose();
        this._onDidChangeContents.dispose();
    }

    private _configureFont(): void {
        const options = this._editor.getOptions();
        const fontInfo = options.get(EditorOption.fontInfo);
        const fontFamily = fontInfo.getMassagedFontFamily();
        const fontSize = options.get(EditorOption.suggestFontSize) || fontInfo.fontSize;
        const lineHeight = options.get(EditorOption.suggestLineHeight) || fontInfo.lineHeight;
        const fontWeight = fontInfo.fontWeight;
        const fontSizePx = `${fontSize}px`;
        const lineHeightPx = `${lineHeight}px`;

        this.domNode.style.fontSize = fontSizePx;
        this.domNode.style.lineHeight = `${lineHeight / fontSize}`;
        this.domNode.style.fontWeight = fontWeight;
        this.domNode.style.fontFeatureSettings = fontInfo.fontFeatureSettings;
        this._type.style.fontFamily = fontFamily;
        this._close.style.height = lineHeightPx;
        this._close.style.width = lineHeightPx;
    }

    getLayoutInfo() {
        const lineHeight =
            this._editor.getOption(EditorOption.suggestLineHeight) ||
            this._editor.getOption(EditorOption.fontInfo).lineHeight;
        const borderWidth = isHighContrast(this._themeService.getColorTheme().type) ? 2 : 1;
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

    renderItem(item: CompletionItem, explainMode: boolean): void {
        this._renderDisposeable.clear();

        let { detail, documentation } = item.completion;

        if (explainMode) {
            let md = '';
            md += `score: ${item.score[0]}\n`;
            md += `prefix: ${item.word ?? '(no prefix)'}\n`;
            md += `word: ${item.completion.filterText ? item.completion.filterText + ' (filterText)' : item.textLabel}\n`;
            md += `distance: ${item.distance} (localityBonus-setting)\n`;
            md += `index: ${item.idx}, based on ${(item.completion.sortText && `sortText: "${item.completion.sortText}"`) || 'label'}\n`;
            md += `commit_chars: ${item.completion.commitCharacters?.join('')}\n`;
            documentation = new MarkdownString().appendCodeblock('empty', md);
            detail = `Provider: ${item.provider._debugDisplayName}`;
        }

        if (!explainMode && !canExpandCompletionItem(item)) {
            this.clearContents();
            return;
        }

        this.domNode.classList.remove('no-docs', 'no-type');

        // --- details

        if (detail) {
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

        // --- documentation
        dom.clearNode(this._docs);
        if (typeof documentation === 'string') {
            this._docs.classList.remove('markdown-docs');
            this._docs.textContent = documentation;
        } else if (documentation) {
            this._docs.classList.add('markdown-docs');
            dom.clearNode(this._docs);
            const renderedContents = this._markdownRendererService.render(documentation, {
                context: this._editor,
                sanitizerConfig: getEditorMarkdownSanitizerConfig(this._editor),
                asyncRenderCallback: () => {
                    this.layout(this._size.width, this._type.clientHeight + this._docs.clientHeight);
                    this._onDidChangeContents.fire(this);
                }
            });
            this._docs.appendChild(renderedContents.element);
            this._renderDisposeable.add(renderedContents);
        }

        this.domNode.classList.toggle('detail-and-doc', !!detail && !!documentation);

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

        this.layout(this._size.width, this._type.clientHeight + this._docs.clientHeight);
        this._onDidChangeContents.fire(this);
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

    focus() {
        this.domNode.focus();
    }
}

export class SuggestDetailsOverlay extends SuggestDetailsPopup<SuggestDetailsWidget> implements IOverlayWidget {
    readonly allowEditorOverflow = true;
    private added = false;

    constructor(widget: SuggestDetailsWidget, private readonly editor: ICodeEditor) {
        super(widget);
    }

    getId(): string {
        return 'suggest.details';
    }

    getPosition(): IOverlayWidgetPosition | null {
        return this.position ? { preference: this.position } : null;
    }

    protected getContainer() {
        return this.editor.getDomNode();
    }

    show(): void {
        if (!this.added) {
            this.editor.addOverlayWidget(this);
            this.added = true;
        }
    }

    protected detach(): void {
        if (this.added) {
            this.editor.removeOverlayWidget(this);
            this.added = false;
        }
    }

    placeAtAnchor(anchor: HTMLElement, preferAlignAtTop: boolean): void {
        this.place(anchor, ['right', 'left', preferAlignAtTop ? 'bottom' : 'top'], preferAlignAtTop);
    }

    protected applyPosition(): void {
        this.editor.layoutOverlayWidget(this);
    }
}

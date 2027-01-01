/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, append, show } from '@vswork/core/browser/dom.js';
import { IconLabel, IIconLabelValueOptions } from '@vswork/ui/base/iconLabel/iconLabel.js';
import { IListRenderer } from '@vswork/ui/base/list/list.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { createMatches } from '@vswork/core/common/filters.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { URI } from '@vswork/core/common/uri.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { getIconClasses } from '@vswork/editor/common/services/getIconClasses.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { FileKind } from '@vswork/platform/files/common/files.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';

import { SimpleCompletionItem } from '@/vs/workbench/services/suggest/browser/simpleCompletionItem.js';

export function getAriaId(index: number): string {
    return `simple-suggest-aria-id-${index}`;
}

export interface ISimpleSuggestionTemplateData {
    readonly root: HTMLElement;

    /**
     * Flexbox
     * < ------------- left ------------ >     < --- right -- >
     * <icon><label><signature><qualifier>     <type><readmore>
     */
    readonly left: HTMLElement;
    readonly right: HTMLElement;

    readonly icon: HTMLElement;
    readonly colorspan: HTMLElement;
    readonly iconLabel: IconLabel;
    readonly iconContainer: HTMLElement;
    readonly parametersLabel: HTMLElement;
    readonly qualifierLabel: HTMLElement;
    /**
     * Showing either `CompletionItem#details` or `CompletionItemLabel#type`
     */
    readonly detailsLabel: HTMLElement;
    // readonly readMore: HTMLElement;
    readonly disposables: DisposableStore;
}

export interface ISimpleSuggestWidgetFontInfo {
    fontFamily: string;
    fontSize: number;
    lineHeight: number;
    fontWeight: string;
    letterSpacing: number;
}

export class SimpleSuggestWidgetItemRenderer implements IListRenderer<
    SimpleCompletionItem,
    ISimpleSuggestionTemplateData
> {
    private readonly _onDidToggleDetails = new Emitter<void>();
    readonly onDidToggleDetails: Event<void> = this._onDidToggleDetails.event;

    private readonly _disposables = new DisposableStore();

    readonly templateId = 'suggestion';

    constructor(
        private readonly _getFontInfo: () => ISimpleSuggestWidgetFontInfo,
        private readonly _onDidFontConfigurationChange: Event<void>,
        @IThemeService private readonly _themeService: IThemeService,
        @IModelService private readonly _modelService: IModelService,
        @ILanguageService private readonly _languageService: ILanguageService
    ) {}

    dispose(): void {
        this._onDidToggleDetails.dispose();
        this._disposables.dispose();
    }

    renderTemplate(container: HTMLElement): ISimpleSuggestionTemplateData {
        const disposables = new DisposableStore();

        const root = container;
        root.classList.add('show-file-icons');

        const icon = append(container, $('.icon'));
        const colorspan = append(icon, $('span.colorspan'));

        const text = append(container, $('.contents'));
        const main = append(text, $('.main'));

        const iconContainer = append(main, $('.icon-label.codicon'));
        const left = append(main, $('span.left'));
        const right = append(main, $('span.right'));

        const iconLabel = new IconLabel(left, { supportHighlights: true, supportIcons: true });
        disposables.add(iconLabel);

        const parametersLabel = append(left, $('span.signature-label'));
        const qualifierLabel = append(left, $('span.qualifier-label'));
        const detailsLabel = append(right, $('span.details-label'));

        // const readMore = append(right, $('span.readMore' + ThemeIcon.asCSSSelector(suggestMoreInfoIcon)));
        // readMore.title = nls.localize('readMore', "Read More");

        const configureFont = () => {
            const fontFeatureSettings = '';
            const { fontFamily, fontSize, lineHeight, fontWeight, letterSpacing } = this._getFontInfo();
            const fontSizePx = `${fontSize}px`;
            const lineHeightPx = `${lineHeight}px`;
            const letterSpacingPx = `${letterSpacing}px`;

            root.style.fontSize = fontSizePx;
            root.style.fontWeight = fontWeight;
            root.style.letterSpacing = letterSpacingPx;
            main.style.fontFamily = fontFamily;
            main.style.fontFeatureSettings = fontFeatureSettings;
            main.style.lineHeight = lineHeightPx;
            icon.style.height = lineHeightPx;
            icon.style.width = lineHeightPx;
            // readMore.style.height = lineHeightPx;
            // readMore.style.width = lineHeightPx;
        };

        configureFont();
        this._disposables.add(this._onDidFontConfigurationChange(() => configureFont()));
        return {
            root,
            left,
            right,
            icon,
            colorspan,
            iconLabel,
            iconContainer,
            parametersLabel,
            qualifierLabel,
            detailsLabel,
            disposables
        };
    }

    renderElement(element: SimpleCompletionItem, index: number, data: ISimpleSuggestionTemplateData): void {
        const { completion } = element;
        data.root.id = getAriaId(index);
        data.colorspan.style.backgroundColor = '';

        const labelOptions: IIconLabelValueOptions = {
            labelEscapeNewLines: true,
            matches: createMatches(element.score)
        };

        // const color: string[] = [];
        // if (completion.kind === CompletionItemKind.Color && _completionItemColor.extract(element, color)) {
        // 	// special logic for 'color' completion items
        // 	data.icon.className = 'icon customcolor';
        // 	data.iconContainer.className = 'icon hide';
        // 	data.colorspan.style.backgroundColor = color[0];

        // } else
        if (completion.kindLabel === 'File' && this._themeService.getFileIconTheme().hasFileIcons) {
            // special logic for 'file' completion items
            data.icon.className = 'icon hide';
            data.iconContainer.className = 'icon hide';
            const labelClasses = getIconClasses(
                this._modelService,
                this._languageService,
                URI.from({ scheme: 'fake', path: element.textLabel }),
                FileKind.FILE
            );
            const detailClasses = getIconClasses(
                this._modelService,
                this._languageService,
                URI.from({ scheme: 'fake', path: completion.detail }),
                FileKind.FILE
            );
            labelOptions.extraClasses = labelClasses.length > detailClasses.length ? labelClasses : detailClasses;
        } else if (completion.kindLabel === 'Folder' && this._themeService.getFileIconTheme().hasFolderIcons) {
            // special logic for 'folder' completion items
            data.icon.className = 'icon hide';
            data.iconContainer.className = 'icon hide';
            labelOptions.extraClasses = [
                getIconClasses(
                    this._modelService,
                    this._languageService,
                    URI.from({ scheme: 'fake', path: element.textLabel }),
                    FileKind.FOLDER
                ),
                getIconClasses(
                    this._modelService,
                    this._languageService,
                    URI.from({ scheme: 'fake', path: completion.detail }),
                    FileKind.FOLDER
                )
            ].flat();
        } else {
            // normal icon
            data.icon.className = 'icon hide';
            data.iconContainer.className = '';
            data.iconContainer.classList.add(
                'suggest-icon',
                ...ThemeIcon.asClassNameArray(completion.icon || Codicon.symbolText)
            );
        }

        // if (completion.tags && completion.tags.indexOf(CompletionItemTag.Deprecated) >= 0) {
        // 	labelOptions.extraClasses = (labelOptions.extraClasses || []).concat(['deprecated']);
        // 	labelOptions.matches = [];
        // }

        data.iconLabel.setLabel(element.textLabel, undefined, labelOptions);
        if (typeof completion.label === 'string') {
            data.parametersLabel.textContent = '';
            data.detailsLabel.textContent = stripNewLines(completion.detail || '');
            data.root.classList.add('string-label');
        } else {
            const labelDetail = stripNewLines(completion.label.detail || '');
            data.parametersLabel.textContent = normalizeLabelDetail(labelDetail);
            data.detailsLabel.textContent = stripNewLines(completion.label.description || '');
            data.root.classList.remove('string-label');
        }

        // if (this._editor.getOption(EditorOption.suggest).showInlineDetails) {
        show(data.detailsLabel);
        // } else {
        // 	hide(data.detailsLabel);
        // }

        // if (canExpandCompletionItem(element)) {
        // 	data.right.classList.add('can-expand-details');
        // 	show(data.readMore);
        // 	data.readMore.onmousedown = e => {
        // 		e.stopPropagation();
        // 		e.preventDefault();
        // 	};
        // 	data.readMore.onclick = e => {
        // 		e.stopPropagation();
        // 		e.preventDefault();
        // 		this._onDidToggleDetails.fire();
        // 	};
        // } else {
        data.right.classList.remove('can-expand-details');
        // hide(data.readMore);
        // data.readMore.onmousedown = null;
        // data.readMore.onclick = null;
        // }
    }

    disposeTemplate(templateData: ISimpleSuggestionTemplateData): void {
        templateData.disposables.dispose();
    }
}

function stripNewLines(str: string): string {
    return str.replace(/\r\n|\r|\n/g, '');
}

const LEADING_PUNCTUATION_OR_SPACE = /^[\s()[\]{}<>"'`~!@#$%^&*+=,.:;?/\\|-]/;

function normalizeLabelDetail(detail: string): string {
    if (!detail) {
        return '';
    }
    return LEADING_PUNCTUATION_OR_SPACE.test(detail) ? detail : ` ${detail}`;
}

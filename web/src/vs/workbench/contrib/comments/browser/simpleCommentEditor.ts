/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { clamp } from '@vswork/core/common/numbers.js';
import { ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import {
    EditorAction,
    EditorContributionInstantiation,
    EditorExtensionsRegistry,
    IEditorContributionDescription
} from '@vswork/editor/browser/editorExtensions.js';
import { ICodeEditorService } from '@vswork/editor/browser/services/codeEditorService.js';
import {
    CodeEditorWidget,
    ICodeEditorWidgetOptions
} from '@vswork/editor/browser/widget/codeEditor/codeEditorWidget.js';
import { EditorOption, IEditorOptions } from '@vswork/editor/common/config/editorOptions.js';
import { ILanguageConfigurationService } from '@vswork/editor/common/languages/languageConfigurationRegistry.js';
import { ILanguageFeaturesService } from '@vswork/editor/common/services/languageFeatures.js';
import { CodeActionController } from '@vswork/editor/contrib/codeAction/browser/codeActionController.js';
import { ContextMenuController } from '@vswork/editor/contrib/contextmenu/browser/contextmenu.js';
import { CopyPasteController } from '@vswork/editor/contrib/dropOrPasteInto/browser/copyPasteController.js';
import { DropIntoEditorController } from '@vswork/editor/contrib/dropOrPasteInto/browser/dropIntoEditorController.js';
import { ContentHoverController } from '@vswork/editor/contrib/hover/browser/contentHoverController.js';
import { GlyphHoverController } from '@vswork/editor/contrib/hover/browser/glyphHoverController.js';
import { InlineCompletionsController } from '@vswork/editor/contrib/inlineCompletions/browser/controller/inlineCompletionsController.js';
import { LinkDetector } from '@vswork/editor/contrib/links/browser/links.js';
import { MessageController } from '@vswork/editor/contrib/message/browser/messageController.js';
import { PlaceholderTextContribution } from '@vswork/editor/contrib/placeholderText/browser/placeholderTextContribution.js';
import { SuggestController } from '@vswork/editor/contrib/suggest/browser/suggestController.js';
import { IAccessibilityService } from '@vswork/platform/accessibility/common/accessibility.js';
import { MenuId } from '@vswork/platform/actions/common/actions.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKey, IContextKeyService, RawContextKey } from '@vswork/platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import { IUserInteractionService } from '@vswork/platform/userInteraction/browser/userInteractionService.js';

// Allowed Editor Contributions:
import { MenuPreventer } from '@/vs/workbench/contrib/codeEditor/browser/menuPreventer.js';
import { SelectionClipboardContributionID } from '@/vs/workbench/contrib/codeEditor/browser/selectionClipboard.js';
import { CommentContextKeys } from '@/vs/workbench/contrib/comments/common/commentContextKeys.js';
import { ICommentThreadWidget } from '@/vs/workbench/contrib/comments/common/commentThreadWidget.js';

export const ctxCommentEditorFocused = new RawContextKey<boolean>('commentEditorFocused', false);
export const MIN_EDITOR_HEIGHT = 5 * 18;
export const MAX_EDITOR_HEIGHT = 25 * 18;

export interface LayoutableEditor {
    getLayoutInfo(): { height: number };
}

export class SimpleCommentEditor extends CodeEditorWidget {
    private _parentThread: ICommentThreadWidget;
    private _commentEditorFocused: IContextKey<boolean>;
    private _commentEditorEmpty: IContextKey<boolean>;

    constructor(
        domElement: HTMLElement,
        options: IEditorOptions,
        scopedContextKeyService: IContextKeyService,
        parentThread: ICommentThreadWidget,
        @IInstantiationService instantiationService: IInstantiationService,
        @ICodeEditorService codeEditorService: ICodeEditorService,
        @ICommandService commandService: ICommandService,
        @IThemeService themeService: IThemeService,
        @INotificationService notificationService: INotificationService,
        @IAccessibilityService accessibilityService: IAccessibilityService,
        @ILanguageConfigurationService
        languageConfigurationService: ILanguageConfigurationService,
        @ILanguageFeaturesService languageFeaturesService: ILanguageFeaturesService,
        @IUserInteractionService userInteractionService: IUserInteractionService
    ) {
        const codeEditorWidgetOptions: ICodeEditorWidgetOptions = {
            contributions: <IEditorContributionDescription[]>[
                {
                    id: MenuPreventer.ID,
                    ctor: MenuPreventer,
                    instantiation: EditorContributionInstantiation.BeforeFirstInteraction
                },
                {
                    id: ContextMenuController.ID,
                    ctor: ContextMenuController,
                    instantiation: EditorContributionInstantiation.BeforeFirstInteraction
                },
                {
                    id: SuggestController.ID,
                    ctor: SuggestController,
                    instantiation: EditorContributionInstantiation.Eager
                },
                ...EditorExtensionsRegistry.getSomeEditorContributions([
                    CopyPasteController.ID,
                    DropIntoEditorController.ID,
                    LinkDetector.ID,
                    MessageController.ID,
                    ContentHoverController.ID,
                    GlyphHoverController.ID,
                    SelectionClipboardContributionID,
                    InlineCompletionsController.ID,
                    CodeActionController.ID,
                    PlaceholderTextContribution.ID
                ])
            ],
            contextMenuId: MenuId.SimpleEditorContext
        };

        super(
            domElement,
            options,
            codeEditorWidgetOptions,
            instantiationService,
            codeEditorService,
            commandService,
            scopedContextKeyService,
            themeService,
            notificationService,
            accessibilityService,
            languageConfigurationService,
            languageFeaturesService,
            userInteractionService
        );

        this._commentEditorFocused = ctxCommentEditorFocused.bindTo(scopedContextKeyService);
        this._commentEditorEmpty = CommentContextKeys.commentIsEmpty.bindTo(scopedContextKeyService);
        this._commentEditorEmpty.set(!this.getModel()?.getValueLength());
        this._parentThread = parentThread;

        this._register(this.onDidFocusEditorWidget((_) => this._commentEditorFocused.set(true)));

        this._register(
            this.onDidChangeModelContent((_e) => this._commentEditorEmpty.set(!this.getModel()?.getValueLength()))
        );
        this._register(this.onDidBlurEditorWidget((_) => this._commentEditorFocused.reset()));
    }

    getParentThread(): ICommentThreadWidget {
        return this._parentThread;
    }

    protected _getActions(): Iterable<EditorAction> {
        return EditorExtensionsRegistry.getEditorActions();
    }

    public override updateOptions(newOptions: Readonly<IEditorOptions> | undefined): void {
        const withLineNumberRemoved: Readonly<IEditorOptions> = { ...newOptions, lineNumbers: 'off' };
        super.updateOptions(withLineNumberRemoved);
    }

    public static getEditorOptions(configurationService: IConfigurationService): IEditorOptions {
        return {
            wordWrap: 'on',
            glyphMargin: false,
            lineNumbers: 'off',
            folding: false,
            selectOnLineNumbers: false,
            scrollbar: {
                vertical: 'visible',
                verticalScrollbarSize: 14,
                horizontal: 'auto',
                useShadows: true,
                verticalHasArrows: false,
                horizontalHasArrows: false,
                alwaysConsumeMouseWheel: false
            },
            overviewRulerLanes: 2,
            lineDecorationsWidth: 0,
            scrollBeyondLastLine: false,
            renderLineHighlight: 'none',
            fixedOverflowWidgets: true,
            acceptSuggestionOnEnter: 'smart',
            minimap: { enabled: false },
            dropIntoEditor: { enabled: true },
            autoClosingBrackets: configurationService.getValue('editor.autoClosingBrackets'),
            quickSuggestions: false,
            accessibilitySupport: configurationService.getValue<'auto' | 'off' | 'on'>('editor.accessibilitySupport'),
            fontFamily: configurationService.getValue('editor.fontFamily'),
            fontSize: configurationService.getValue('editor.fontSize'),
            allowVariableLineHeights: false
        };
    }
}

/**
 * The height of a comment editor that fits its content, within the heights that suit its parent editor.
 * @param heightLimit The tallest that the editor may grow, when its thread has less room for it than suits the parent
 * editor, such as a floating thread that is as tall as it can be. The editor stays at least its minimum height.
 */
export function calculateEditorHeight(
    parentEditor: LayoutableEditor,
    editor: ICodeEditor,
    currentHeight: number,
    heightLimit = Number.POSITIVE_INFINITY
): number {
    const viewModel = editor._getViewModel();
    if (!viewModel) {
        return currentHeight;
    }
    const layoutInfo = editor.getLayoutInfo();
    const lineHeight = editor.getOption(EditorOption.lineHeight);
    const contentHeight = viewModel.getLineCount() * lineHeight; // Can't just call getContentHeight() because it returns an incorrect, large, value when the editor is first created.
    const maxHeight = clamp(
        Math.min(parentEditor.getLayoutInfo().height - 90, heightLimit),
        MIN_EDITOR_HEIGHT,
        MAX_EDITOR_HEIGHT
    );
    const padding = editor.getOption(EditorOption.padding);
    if (padding.top || padding.bottom) {
        return clamp(contentHeight + padding.top + padding.bottom, MIN_EDITOR_HEIGHT, maxHeight);
    }
    if (contentHeight > layoutInfo.height || (contentHeight < layoutInfo.height && currentHeight > MIN_EDITOR_HEIGHT)) {
        const linesToAdd = Math.ceil((contentHeight - layoutInfo.height) / lineHeight);
        const proposedHeight = layoutInfo.height + lineHeight * linesToAdd;
        return clamp(proposedHeight, MIN_EDITOR_HEIGHT, maxHeight);
    }
    return currentHeight;
}

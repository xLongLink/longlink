/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { EmptyTextEditorHintContentWidget, emptyTextEditorHintSetting } from '@/ui/features/codeEditor/emptyTextEditorHint/emptyTextEditorHintContentWidget.js';
import { onUnexpectedError } from '@/vs/base/common/errors.js';
import { Disposable } from '@/vs/base/common/lifecycle.js';
import { Schemas } from '@/vs/base/common/network.js';
import { localize } from '@/vs/nls.js';
import { ICodeEditor } from '@/vs/editor/browser/editorBrowser.js';
import { ConfigurationChangedEvent, EditorOption } from '@/vs/editor/common/config/editorOptions.js';
import { PLAINTEXT_LANGUAGE_ID } from '@/vs/editor/common/languages/modesRegistry.js';
import { ITextModel } from '@/vs/editor/common/model.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { IContextKey, RawContextKey } from '@/vs/platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';

import { IEditorResolverService } from '@/vs/workbench/services/editor/common/editorResolverService.js';
import { LOG_MODE_ID, OUTPUT_MODE_ID } from '@/vs/workbench/services/output/common/output.js';
import { SEARCH_RESULT_LANGUAGE_ID } from '@/vs/workbench/services/search/common/search.js';
import {
    emptyEditorHintActionsSetting,
    EmptyEditorHintActionsWidget,
    IEmptyEditorHintActionsSize
} from '@/ui/features/codeEditor/emptyTextEditorHint/emptyEditorHintActions.js';
import { canOpenInMarkdownEditor } from '@/vs/workbench/contrib/codeEditor/browser/emptyTextEditorHint/emptyEditorHintReopen.js';
import { EmptyEditorHintVariant } from '@/vs/workbench/contrib/codeEditor/browser/emptyTextEditorHint/emptyTextEditorHintTelemetry.js';
import { EmptyTextEditorHintContributionId, IEmptyTextEditorHintContribution } from '@/vs/workbench/contrib/codeEditor/browser/emptyTextEditorHint/emptyTextEditorHintTypes.js';

export const emptyEditorHintOpenInMarkdownEditorSetting =
    'workbench.editor.experimental.emptyEditorHintOpenInMarkdownEditor';

/** Lets Escape hide either variant of the hint. */
export const EmptyEditorHintVisible = new RawContextKey<boolean>(
    'emptyEditorHintVisible',
    false,
    localize('emptyEditorHintVisible', 'Whether the empty editor hint is shown')
);

export class EmptyTextEditorHintContribution extends Disposable implements IEmptyTextEditorHintContribution {
    static readonly ID = EmptyTextEditorHintContributionId;

    private textHintContentWidget: EmptyTextEditorHintContentWidget | EmptyEditorHintActionsWidget | undefined;

    private readonly hintVisible: IContextKey<boolean>;

    /** The text models for which the user closed the hint. Untitled URIs are reused, models are not; held weakly so disposed models are dropped. */
    private readonly closedForModels = new WeakSet<ITextModel>();

    /** Set while the editor is too small for the list of actions, so that the classic hint is shown until it grows. */
    private actionsRequiredSize: IEmptyEditorHintActionsSize | undefined;

    constructor(
        protected readonly editor: ICodeEditor,
        @IConfigurationService
        private readonly configurationService: IConfigurationService,
        @IInstantiationService
        private readonly instantiationService: IInstantiationService,
        @IEditorResolverService
        private readonly editorResolverService: IEditorResolverService
    ) {
        super();

        this.hintVisible = EmptyEditorHintVisible.bindTo(this.editor.contextKeyService);

        this._register(this.editor.onDidChangeModel(() => this.update()));
        this._register(this.editor.onDidChangeModelLanguage(() => this.update()));
        this._register(this.editor.onDidChangeModelContent(() => this.update()));
        this._register(this.editorResolverService.onDidChangeEditorRegistrations(() => this.update()));
        this._register(this.editor.onDidChangeModelDecorations(() => this.update()));
        this._register(
            this.editor.onDidLayoutChange(() => {
                if (this.actionsRequiredSize) {
                    this.update();
                }
            })
        );
        this._register(
            this.editor.onDidChangeConfiguration((e: ConfigurationChangedEvent) => {
                if (e.hasChanged(EditorOption.readOnly)) {
                    this.update();
                }
            })
        );
        this._register(
            this.configurationService.onDidChangeConfiguration((e) => {
                if (
                    e.affectsConfiguration(emptyTextEditorHintSetting) ||
                    e.affectsConfiguration(emptyEditorHintActionsSetting) ||
                    e.affectsConfiguration(emptyEditorHintOpenInMarkdownEditorSetting)
                ) {
                    this.update();
                }
            })
        );
    }

    protected shouldRenderHint() {
        const configValue = this.configurationService.getValue(emptyTextEditorHintSetting);
        if (configValue === 'hidden') {
            return false;
        }

        if (this.editor.getOption(EditorOption.readOnly)) {
            return false;
        }

        const model = this.editor.getModel();
        const languageId = model?.getLanguageId();
        if (
            !model ||
            languageId === OUTPUT_MODE_ID ||
            languageId === LOG_MODE_ID ||
            languageId === SEARCH_RESULT_LANGUAGE_ID
        ) {
            return false;
        }

        if (this.closedForModels.has(model)) {
            return false;
        }

        if (this.editor.getModel()?.getValueLength()) {
            return false;
        }

        const hasConflictingDecorations = Boolean(
            this.editor
                .getLineDecorations(1)
                ?.find(
                    (d) =>
                        d.options.beforeContentClassName ||
                        d.options.afterContentClassName ||
                        d.options.before?.content ||
                        d.options.after?.content
                )
        );
        if (hasConflictingDecorations) {
            return false;
        }

        const shouldRenderDefaultHint = model?.uri.scheme === Schemas.untitled && languageId === PLAINTEXT_LANGUAGE_ID;
        return shouldRenderDefaultHint;
    }

    /**
     * The list of actions is experimental and only offered for new untitled files, not in diff editors.
     */
    private shouldRenderActions(): boolean {
        return (
            this.isUntitledOutsideDiffEditor() &&
            this.configurationService.getValue<boolean>(emptyEditorHintActionsSetting) === true &&
            this.actionsFit()
        );
    }

    private shouldOfferMarkdownEditor(): boolean {
        const model = this.editor.getModel();
        return (
            !!model &&
            this.isUntitledOutsideDiffEditor() &&
            this.configurationService.getValue<boolean>(emptyEditorHintOpenInMarkdownEditorSetting) === true &&
            canOpenInMarkdownEditor(this.editorResolverService, model.uri)
        );
    }

    private isUntitledOutsideDiffEditor(): boolean {
        return (
            this.editor.getModel()?.uri.scheme === Schemas.untitled && !this.editor.getOption(EditorOption.inDiffEditor)
        );
    }

    /**
     * Whether the editor is large enough for the list of actions, after it did not fit before.
     */
    private actionsFit(): boolean {
        if (!this.actionsRequiredSize) {
            return true;
        }
        const layoutInfo = this.editor.getLayoutInfo();
        return (
            layoutInfo.width - layoutInfo.verticalScrollbarWidth >= this.actionsRequiredSize.width &&
            layoutInfo.height >= this.actionsRequiredSize.height
        );
    }

    private getVariant(): EmptyEditorHintVariant | undefined {
        if (!this.shouldRenderHint()) {
            return undefined;
        }
        if (this.shouldRenderActions()) {
            return 'actions';
        }
        return this.shouldOfferMarkdownEditor() ? 'classicMarkdownEditor' : 'classic';
    }

    protected update(): void {
        const variant = this.getVariant();
        if (this.textHintContentWidget && this.textHintContentWidget.variant !== variant) {
            this.disposeHint();
        }
        if (variant && !this.textHintContentWidget) {
            this.textHintContentWidget = variant === 'actions' ? this.createActionsWidget() : undefined;
            // The list of actions falls back to the classic hint if it does not fit
            this.textHintContentWidget ??= this.instantiationService.createInstance(
                EmptyTextEditorHintContentWidget,
                this.editor,
                this.shouldOfferMarkdownEditor(),
                { close: () => this.hideForModel() }
            );
            this.hintVisible.set(true);
        }
    }

    /**
     * Creates the list of actions, or returns `undefined` if it does not fit into the editor.
     */
    private createActionsWidget(): EmptyEditorHintActionsWidget | undefined {
        const widget: EmptyEditorHintActionsWidget = this.instantiationService.createInstance(
            EmptyEditorHintActionsWidget,
            this.editor,
            {
                close: () => this.hideForModel(),
                dontShowAgain: () => {
                    this.configurationService
                        .updateValue(emptyTextEditorHintSetting, 'hidden')
                        ?.catch(onUnexpectedError);
                    this.disposeHint();
                },
                doesNotFit: () => {
                    this.actionsRequiredSize = widget.requiredSize;
                    this.update();
                }
            }
        );
        if (!widget.fits) {
            this.actionsRequiredSize = widget.requiredSize;
            widget.dispose();
            return undefined;
        }
        this.actionsRequiredSize = undefined;
        return widget;
    }

    disposeHint(): void {
        this.textHintContentWidget?.dispose();
        this.textHintContentWidget = undefined;
        this.hintVisible.reset();
    }

    closeHint(): void {
        this.textHintContentWidget?.close('closeEscape');
    }

    /** Until the text model is disposed; not persisted. */
    private hideForModel(): void {
        const model = this.editor.getModel();
        if (model) {
            this.closedForModels.add(model);
        }
        this.disposeHint();
    }

    override dispose(): void {
        super.dispose();

        this.disposeHint();
    }
}

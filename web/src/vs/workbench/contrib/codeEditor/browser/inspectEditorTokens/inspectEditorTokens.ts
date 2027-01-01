/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { InspectEditorTokensWidget } from '@/ui/features/codeEditor/inspectEditorTokens/inspectEditorTokensWidget.js';
import { KeyCode } from '@/vs/base/common/keyCodes.js';
import { Disposable } from '@/vs/base/common/lifecycle.js';
import { Schemas } from '@/vs/base/common/network.js';
import * as nls from '@/vs/nls.js';
import { ICodeEditor } from '@/vs/editor/browser/editorBrowser.js';
import {
    EditorAction,
    EditorContributionInstantiation,
    registerEditorAction,
    registerEditorContribution,
    ServicesAccessor
} from '@/vs/editor/browser/editorExtensions.js';
import { IEditorContribution } from '@/vs/editor/common/editorCommon.js';
import { ILanguageService } from '@/vs/editor/common/languages/language.js';
import { ILanguageFeaturesService } from '@/vs/editor/common/services/languageFeatures.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { INotificationService } from '@/vs/platform/notification/common/notification.js';

import { ITextMateTokenizationService } from '@/vs/workbench/services/textMate/browser/textMateTokenizationFeature.js';
import { IWorkbenchThemeService } from '@/vs/workbench/services/themes/common/workbenchThemeService.js';

export class InspectEditorTokensController extends Disposable implements IEditorContribution {
    public static readonly ID = 'editor.contrib.inspectEditorTokens';

    public static get(editor: ICodeEditor): InspectEditorTokensController | null {
        return editor.getContribution<InspectEditorTokensController>(InspectEditorTokensController.ID);
    }

    private _editor: ICodeEditor;
    private _textMateService: ITextMateTokenizationService;
    private _themeService: IWorkbenchThemeService;
    private _languageService: ILanguageService;
    private _notificationService: INotificationService;
    private _configurationService: IConfigurationService;
    private _languageFeaturesService: ILanguageFeaturesService;
    private _widget: InspectEditorTokensWidget | null;

    constructor(
        editor: ICodeEditor,
        @ITextMateTokenizationService textMateService: ITextMateTokenizationService,
        @ILanguageService languageService: ILanguageService,
        @IWorkbenchThemeService themeService: IWorkbenchThemeService,
        @INotificationService notificationService: INotificationService,
        @IConfigurationService configurationService: IConfigurationService,
        @ILanguageFeaturesService languageFeaturesService: ILanguageFeaturesService
    ) {
        super();
        this._editor = editor;
        this._textMateService = textMateService;
        this._themeService = themeService;
        this._languageService = languageService;
        this._notificationService = notificationService;
        this._configurationService = configurationService;
        this._languageFeaturesService = languageFeaturesService;
        this._widget = null;

        this._register(this._editor.onDidChangeModel((_e) => this.stop()));
        this._register(this._editor.onDidChangeModelLanguage((_e) => this.stop()));
        this._register(this._editor.onKeyUp((e) => e.keyCode === KeyCode.Escape && this.stop()));
    }

    public override dispose(): void {
        this.stop();
        super.dispose();
    }

    public launch(): void {
        if (this._widget) {
            return;
        }
        if (!this._editor.hasModel()) {
            return;
        }
        if (this._editor.getModel().uri.scheme === Schemas.vscodeNotebookCell) {
            // disable in notebooks
            return;
        }
        this._widget = new InspectEditorTokensWidget(
            this._editor,
            this._textMateService,
            this._languageService,
            this._themeService,
            this._notificationService,
            this._configurationService,
            this._languageFeaturesService,
            () => this.stop()
        );
    }

    public stop(): void {
        if (this._widget) {
            this._widget.dispose();
            this._widget = null;
        }
    }

    public toggle(): void {
        if (!this._widget) {
            this.launch();
        } else {
            this.stop();
        }
    }
}

class InspectEditorTokens extends EditorAction {
    constructor() {
        super({
            id: 'editor.action.inspectTMScopes',
            label: nls.localize2('inspectEditorTokens', 'Developer: Inspect Editor Tokens and Scopes'),
            precondition: undefined
        });
    }

    public run(accessor: ServicesAccessor, editor: ICodeEditor): void {
        const controller = InspectEditorTokensController.get(editor);
        controller?.toggle();
    }
}

registerEditorContribution(
    InspectEditorTokensController.ID,
    InspectEditorTokensController,
    EditorContributionInstantiation.Lazy
);
registerEditorAction(InspectEditorTokens);

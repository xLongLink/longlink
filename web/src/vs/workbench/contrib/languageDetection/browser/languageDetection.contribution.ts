/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ThrottledDelayer } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { getCodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import { ServicesAccessor } from '@vswork/editor/browser/editorExtensions.js';
import { EditorContextKeys } from '@vswork/editor/common/editorContextKeys.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { Action2, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';

import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@/vs/workbench/common/contributions.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import {
    ILanguageDetectionService,
    LanguageDetectionHintConfig,
    LanguageDetectionLanguageEventSource
} from '@/vs/workbench/services/languageDetection/common/languageDetectionWorkerService.js';
import {
    IStatusbarEntry,
    IStatusbarEntryAccessor,
    IStatusbarService,
    StatusbarAlignment
} from '@/vs/workbench/services/statusbar/browser/statusbar.js';
import { NOTEBOOK_EDITOR_EDITABLE } from '@/vs/workbench/contrib/notebook/common/notebookContextKeys.js';

const detectLanguageCommandId = 'editor.detectLanguage';

class LanguageDetectionStatusContribution implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.languageDetectionStatus';

    private static readonly _id = 'status.languageDetectionStatus';

    private readonly _disposables = new DisposableStore();
    private _combinedEntry?: IStatusbarEntryAccessor;
    private _delayer = new ThrottledDelayer(1000);
    private readonly _renderDisposables = new DisposableStore();

    constructor(
        @ILanguageDetectionService
        private readonly _languageDetectionService: ILanguageDetectionService,
        @IStatusbarService private readonly _statusBarService: IStatusbarService,
        @IConfigurationService
        private readonly _configurationService: IConfigurationService,
        @IEditorService private readonly _editorService: IEditorService,
        @ILanguageService private readonly _languageService: ILanguageService,
        @IKeybindingService private readonly _keybindingService: IKeybindingService
    ) {
        _editorService.onDidActiveEditorChange(() => this._update(true), this, this._disposables);
        this._update(false);
    }

    dispose(): void {
        this._disposables.dispose();
        this._delayer.dispose();
        this._combinedEntry?.dispose();
        this._renderDisposables.dispose();
    }

    private _update(clear: boolean): void {
        if (clear) {
            this._combinedEntry?.dispose();
            this._combinedEntry = undefined;
        }
        this._delayer.trigger(() => this._doUpdate())?.catch(onUnexpectedError);
    }

    private async _doUpdate(): Promise<void> {
        const editor = getCodeEditor(this._editorService.activeTextEditorControl);

        this._renderDisposables.clear();

        // update when editor language changes
        editor?.onDidChangeModelLanguage(() => this._update(true), this, this._renderDisposables);
        editor?.onDidChangeModelContent(() => this._update(false), this, this._renderDisposables);
        const editorModel = editor?.getModel();
        const editorUri = editorModel?.uri;
        const existingId = editorModel?.getLanguageId();
        const enablementConfig = this._configurationService.getValue<LanguageDetectionHintConfig>(
            'workbench.editor.languageDetectionHints'
        );
        const enabled = typeof enablementConfig === 'object' && enablementConfig?.untitledEditors;
        const disableLightbulb = !enabled || editorUri?.scheme !== Schemas.untitled || !existingId;

        if (disableLightbulb || !editorUri) {
            this._combinedEntry?.dispose();
            this._combinedEntry = undefined;
        } else {
            const lang = await this._languageDetectionService.detectLanguage(editorUri);
            const skip: Record<string, string | undefined> = { jsonc: 'json' };
            const existing = editorModel.getLanguageId();
            if (lang && lang !== existing && skip[existing] !== lang) {
                const detectedName = this._languageService.getLanguageName(lang) || lang;
                const tooltip = this._keybindingService.appendKeybinding(
                    localize('status.autoDetectLanguage', 'Accept Detected Language: {0}', detectedName),
                    detectLanguageCommandId
                );

                const props: IStatusbarEntry = {
                    name: localize('langDetection.name', 'Language Detection'),
                    ariaLabel: localize('langDetection.aria', 'Change to Detected Language: {0}', lang),
                    tooltip,
                    command: detectLanguageCommandId,
                    text: '$(lightbulb-autofix)'
                };
                if (!this._combinedEntry) {
                    this._combinedEntry = this._statusBarService.addEntry(
                        props,
                        LanguageDetectionStatusContribution._id,
                        StatusbarAlignment.RIGHT,
                        {
                            location: { id: 'status.editor.mode', priority: 100.1 },
                            alignment: StatusbarAlignment.RIGHT,
                            compact: true
                        }
                    );
                } else {
                    this._combinedEntry.update(props);
                }
            } else {
                this._combinedEntry?.dispose();
                this._combinedEntry = undefined;
            }
        }
    }
}

registerWorkbenchContribution2(
    LanguageDetectionStatusContribution.ID,
    LanguageDetectionStatusContribution,
    WorkbenchPhase.AfterRestored
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: detectLanguageCommandId,
                title: localize2('detectlang', 'Detect Language from Content'),
                f1: true,
                precondition: ContextKeyExpr.and(
                    NOTEBOOK_EDITOR_EDITABLE.toNegated(),
                    EditorContextKeys.editorTextFocus
                ),
                keybinding: {
                    primary: KeyCode.KeyD | KeyMod.Alt | KeyMod.Shift,
                    weight: KeybindingWeight.WorkbenchContrib
                }
            });
        }

        async run(accessor: ServicesAccessor): Promise<void> {
            const editorService = accessor.get(IEditorService);
            const languageDetectionService = accessor.get(ILanguageDetectionService);
            const editor = getCodeEditor(editorService.activeTextEditorControl);
            const notificationService = accessor.get(INotificationService);
            const editorUri = editor?.getModel()?.uri;
            if (editorUri) {
                const lang = await languageDetectionService.detectLanguage(editorUri);
                if (lang) {
                    editor.getModel()?.setLanguage(lang, LanguageDetectionLanguageEventSource);
                } else {
                    notificationService.warn(localize('noDetection', 'Unable to detect editor language'));
                }
            }
        }
    }
);

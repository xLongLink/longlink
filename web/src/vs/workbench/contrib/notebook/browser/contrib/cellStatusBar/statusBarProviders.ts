/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { ResourceMap } from '@vswork/core/common/map.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import {
    ILanguageDetectionService,
    LanguageDetectionHintConfig
} from '@/vs/workbench/services/languageDetection/common/languageDetectionWorkerService.js';
import { NotebookCellTextModel } from '@/vs/workbench/contrib/notebook/common/model/notebookCellTextModel.js';
import { NotebookTextModel } from '@/vs/workbench/contrib/notebook/common/model/notebookTextModel.js';
import { INotebookCellStatusBarService } from '@/vs/workbench/contrib/notebook/common/notebookCellStatusBarService.js';
import {
    CellKind,
    CellStatusbarAlignment,
    INotebookCellStatusBarItem,
    INotebookCellStatusBarItemList,
    INotebookCellStatusBarItemProvider
} from '@/vs/workbench/contrib/notebook/common/notebookCommon.js';
import { INotebookKernelService } from '@/vs/workbench/contrib/notebook/common/notebookKernelService.js';
import { INotebookService } from '@/vs/workbench/contrib/notebook/common/notebookService.js';
import { CHANGE_CELL_LANGUAGE, DETECT_CELL_LANGUAGE } from '@/vs/workbench/contrib/notebook/browser/notebookBrowser.js';

class CellStatusBarLanguagePickerProvider implements INotebookCellStatusBarItemProvider {
    readonly viewType = '*';

    constructor(
        @INotebookService private readonly _notebookService: INotebookService,
        @ILanguageService private readonly _languageService: ILanguageService
    ) {}

    provideCellStatusBarItems(
        uri: URI,
        index: number,
        _token: CancellationToken
    ): Promise<INotebookCellStatusBarItemList | undefined> {
        const doc = this._notebookService.getNotebookTextModel(uri);
        const cell = doc?.cells[index];
        if (!cell) {
            return Promise.resolve(undefined);
        }

        const statusBarItems: INotebookCellStatusBarItem[] = [];
        let displayLanguage = cell.language;
        if (cell.cellKind === CellKind.Markup) {
            displayLanguage = 'markdown';
        } else {
            const registeredId = this._languageService.getLanguageIdByLanguageName(cell.language);
            if (registeredId) {
                displayLanguage = this._languageService.getLanguageName(displayLanguage) ?? displayLanguage;
            } else {
                statusBarItems.push({
                    text: `$(dialog-warning)`,
                    command: CHANGE_CELL_LANGUAGE,
                    tooltip: localize(
                        'unknownLanguage',
                        "Unknown cell language '{0}'. Select a language.",
                        cell.language
                    ),
                    alignment: CellStatusbarAlignment.Right,
                    priority: -Number.MAX_SAFE_INTEGER + 1
                });
            }
        }

        statusBarItems.push({
            text: displayLanguage,
            command: CHANGE_CELL_LANGUAGE,
            tooltip: localize('notebook.cell.status.language', 'Select Cell Language Mode'),
            alignment: CellStatusbarAlignment.Right,
            priority: -Number.MAX_SAFE_INTEGER
        });
        return Promise.resolve({ items: statusBarItems });
    }
}

export class CellStatusBarLanguageDetectionProvider extends Disposable implements INotebookCellStatusBarItemProvider {
    readonly viewType = '*';

    private readonly cache = new ResourceMap<{
        notebook: NotebookTextModel;
        cell: NotebookCellTextModel;
        contentVersion: number;
        updateTimestamp: number;
        cellLanguage: string;

        guess?: string;
    }>();

    constructor(
        @INotebookService private readonly _notebookService: INotebookService,
        @INotebookKernelService
        private readonly _notebookKernelService: INotebookKernelService,
        @ILanguageService private readonly _languageService: ILanguageService,
        @IConfigurationService
        private readonly _configurationService: IConfigurationService,
        @ILanguageDetectionService
        private readonly _languageDetectionService: ILanguageDetectionService,
        @IKeybindingService private readonly _keybindingService: IKeybindingService
    ) {
        super();
        this._register(
            this._notebookService.onWillRemoveNotebookDocument((notebook) => {
                for (const [cellUri, cached] of this.cache) {
                    if (cached.notebook === notebook) {
                        this.cache.delete(cellUri);
                    }
                }
            })
        );
    }

    async provideCellStatusBarItems(
        uri: URI,
        index: number,
        _token: CancellationToken
    ): Promise<INotebookCellStatusBarItemList | undefined> {
        const doc = this._notebookService.getNotebookTextModel(uri);
        const cell = doc?.cells[index];
        if (!cell) {
            return;
        }

        const enablementConfig = this._configurationService.getValue<LanguageDetectionHintConfig>(
            'workbench.editor.languageDetectionHints'
        );
        const enabled = typeof enablementConfig === 'object' && enablementConfig?.notebookEditors;
        if (!enabled) {
            return;
        }
        const cellUri = cell.uri;
        const contentVersion = cell.textModel?.getVersionId();
        if (!contentVersion) {
            return;
        }

        const currentLanguageId =
            cell.cellKind === CellKind.Markup
                ? 'markdown'
                : this._languageService.getLanguageIdByLanguageName(cell.language) || cell.language;

        let cached = this.cache.get(cellUri);
        if (cached?.cell !== cell) {
            // a different cell instance (e.g. after reopening the notebook) must not reuse a previous guess
            cached = {
                notebook: doc,
                cell,
                cellLanguage: currentLanguageId, // force a re-compute upon a change in configured language
                updateTimestamp: 0, // facilitates a disposable-free debounce operation
                contentVersion: 1 // dont run for the initial contents, only on update
            };
            this.cache.set(cellUri, cached);
        }

        if (
            cached.cellLanguage !== currentLanguageId ||
            (cached.updateTimestamp < Date.now() - 1000 && cached.contentVersion !== contentVersion)
        ) {
            cached.updateTimestamp = Date.now();
            cached.cellLanguage = currentLanguageId;
            cached.contentVersion = contentVersion;

            const kernel = this._notebookKernelService.getSelectedOrSuggestedKernel(doc);
            if (kernel) {
                const supportedLangs = [...kernel.supportedLanguages, 'markdown'];
                cached.guess = await this._languageDetectionService.detectLanguage(cell.uri, supportedLangs);
            }
        }

        const items: INotebookCellStatusBarItem[] = [];
        if (cached.guess && currentLanguageId !== cached.guess) {
            const detectedName = this._languageService.getLanguageName(cached.guess) || cached.guess;
            const tooltip = this._keybindingService.appendKeybinding(
                localize('notebook.cell.status.autoDetectLanguage', 'Accept Detected Language: {0}', detectedName),
                DETECT_CELL_LANGUAGE
            );
            items.push({
                text: '$(lightbulb-autofix)',
                command: DETECT_CELL_LANGUAGE,
                tooltip,
                alignment: CellStatusbarAlignment.Right,
                priority: -Number.MAX_SAFE_INTEGER + 1
            });
        }

        return { items };
    }
}

class BuiltinCellStatusBarProviders extends Disposable {
    static readonly ID = 'workbench.contrib.builtinCellStatusBarProviders';

    constructor(
        @IInstantiationService instantiationService: IInstantiationService,
        @INotebookCellStatusBarService
        notebookCellStatusBarService: INotebookCellStatusBarService
    ) {
        super();

        this._register(
            notebookCellStatusBarService.registerCellStatusBarItemProvider(
                instantiationService.createInstance(CellStatusBarLanguagePickerProvider)
            )
        );
        const languageDetectionProvider = this._register(
            instantiationService.createInstance(CellStatusBarLanguageDetectionProvider)
        );
        this._register(notebookCellStatusBarService.registerCellStatusBarItemProvider(languageDetectionProvider));
    }
}

registerWorkbenchContribution2(
    BuiltinCellStatusBarProviders.ID,
    BuiltinCellStatusBarProviders,
    WorkbenchPhase.AfterRestored
);

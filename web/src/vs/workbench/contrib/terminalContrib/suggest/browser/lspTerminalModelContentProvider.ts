/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { asPromise } from '@vswork/core/common/async.js';
import { Disposable, MutableDisposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { URI } from '@vswork/core/common/uri.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ITextModelContentProvider, ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import {
    ICommandDetectionCapability,
    ITerminalCapabilityStore,
    TerminalCapability
} from '@vswork/platform/terminal/common/capabilities/capabilities.js';
import { TerminalShellType } from '@vswork/platform/terminal/common/terminal.js';

import { VSCODE_LSP_TERMINAL_PROMPT_TRACKER } from '@/vs/workbench/contrib/terminalContrib/suggest/browser/lspTerminalUtil.js';

export interface ILspTerminalModelContentProvider extends ITextModelContentProvider {
    setContent(content: string): void;
    dispose(): void;
}

export class LspTerminalModelContentProvider
    extends Disposable
    implements ILspTerminalModelContentProvider, ITextModelContentProvider
{
    static readonly scheme = Schemas.vscodeTerminal;
    private _commandDetection: ICommandDetectionCapability | undefined;
    private _capabilitiesStore: ITerminalCapabilityStore;
    private readonly _virtualTerminalDocumentUri: URI;
    private _shellType: TerminalShellType | undefined;
    private readonly _onCommandFinishedListener = this._register(new MutableDisposable());

    constructor(
        capabilityStore: ITerminalCapabilityStore,
        terminalId: number,
        virtualTerminalDocument: URI,
        shellType: TerminalShellType | undefined,
        @ITextModelService textModelService: ITextModelService,
        @IModelService private readonly _modelService: IModelService,
        @ILanguageService private readonly _languageService: ILanguageService
    ) {
        super();
        this._register(textModelService.registerTextModelContentProvider(LspTerminalModelContentProvider.scheme, this));
        this._capabilitiesStore = capabilityStore;
        this._commandDetection = this._capabilitiesStore.get(TerminalCapability.CommandDetection);
        this._registerTerminalCommandFinishedListener();
        this._virtualTerminalDocumentUri = virtualTerminalDocument;
        this._shellType = shellType;
    }

    // Listens to onDidChangeShellType event from `terminal.suggest.contribution.ts`
    shellTypeChanged(shellType: TerminalShellType | undefined): void {
        this._shellType = shellType;
    }

    /**
     * Sets or updates content for a terminal virtual document.
     * This is when user has executed succesful command in terminal.
     * Transfer the content to virtual document, and relocate delimiter to get terminal prompt ready for next prompt.
     */
    setContent(content: string): void {
        const model = this._modelService.getModel(this._virtualTerminalDocumentUri);
        if (this._shellType) {
            if (model) {
                const existingContent = model.getValue();
                if (existingContent === '') {
                    model.setValue(VSCODE_LSP_TERMINAL_PROMPT_TRACKER);
                } else {
                    // If we are appending to existing content, remove delimiter, attach new content, and re-add delimiter
                    const delimiterIndex = existingContent.lastIndexOf(VSCODE_LSP_TERMINAL_PROMPT_TRACKER);
                    const sanitizedExistingContent =
                        delimiterIndex !== -1 ? existingContent.substring(0, delimiterIndex) : existingContent;

                    const newContent =
                        sanitizedExistingContent + '\n' + content + '\n' + VSCODE_LSP_TERMINAL_PROMPT_TRACKER;
                    model.setValue(newContent);
                }
            }
        }
    }

    /**
     * Real-time conversion of terminal input to virtual document happens here.
     * This is when user types in terminal, and we want to track the input.
     * We want to track the input and update the virtual document.
     * Note: This is for non-executed command.
     */
    trackPromptInputToVirtualFile(content: string): void {
        this._commandDetection = this._capabilitiesStore.get(TerminalCapability.CommandDetection);
        const model = this._modelService.getModel(this._virtualTerminalDocumentUri);
        if (this._shellType) {
            if (model) {
                const existingContent = model.getValue();
                const delimiterIndex = existingContent.lastIndexOf(VSCODE_LSP_TERMINAL_PROMPT_TRACKER);

                // Keep content only up to delimiter
                const sanitizedExistingContent =
                    delimiterIndex !== -1 ? existingContent.substring(0, delimiterIndex) : existingContent;

                // Combine base content with new content
                const newContent = sanitizedExistingContent + VSCODE_LSP_TERMINAL_PROMPT_TRACKER + content;

                model.setValue(newContent);
            }
        }
    }

    private _registerTerminalCommandFinishedListener(): void {
        const attachListener = () => {
            if (this._onCommandFinishedListener.value) {
                return;
            }

            // Inconsistent repro: Covering case where commandDetection is available but onCommandFinished becomes available later
            if (this._commandDetection && this._commandDetection.onCommandFinished) {
                this._onCommandFinishedListener.value = this._register(
                    this._commandDetection.onCommandFinished((e) => {
                        if (e.exitCode === 0 && this._shellType) {
                            this.setContent(e.command);
                        }
                    })
                );
            }
        };
        attachListener();

        // Listen to onDidAddCapabilityType because command detection is not available until later
        this._register(
            this._capabilitiesStore.onDidAddCommandDetectionCapability((e) => {
                this._commandDetection = e;
                attachListener();
            })
        );
    }

    provideTextContent(resource: URI): Promise<ITextModel | null> {
        return asPromise(() => {
            const existing = this._modelService.getModel(resource);

            if (existing && !existing.isDisposed()) {
                return existing;
            }

            const languageId = this._languageService.guessLanguageIdByFilepathOrFirstLine(resource);

            const languageSelection = languageId
                ? this._languageService.createById(languageId)
                : this._languageService.createById('plaintext');

            return this._modelService.createModel('', languageSelection, resource, false);
        });
    }
}

/**
 * Creates a terminal language virtual URI.
 */
// TODO: Make this [OS generic](https://github.com/microsoft/vscode/issues/249477)
export function createTerminalLanguageVirtualUri(terminalId: number, languageExtension: string): URI {
    return URI.from({ scheme: Schemas.vscodeTerminal, path: `/terminal${terminalId}.${languageExtension}` });
}

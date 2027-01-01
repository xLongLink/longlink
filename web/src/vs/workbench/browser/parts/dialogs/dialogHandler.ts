/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Dialog, DialogContentsAlignment, IDialogResult } from '@vswork/ui/base/dialog/dialog.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { handleAsync, onUnexpectedError } from '@vswork/core/common/errors.js';
import { IMarkdownString } from '@vswork/core/common/htmlContent.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import Severity from '@vswork/core/common/severity.js';
import { localize } from '@vswork/core/nls.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import {
    AbstractDialogHandler,
    DialogType,
    IAsyncPromptResult,
    ICheckbox,
    IConfirmation,
    IConfirmationResult,
    ICustomDialogOptions,
    IInput,
    IInputElement,
    IInputResult,
    IPrompt
} from '@vswork/platform/dialogs/common/dialogs.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { ILayoutService } from '@vswork/platform/layout/browser/layoutService.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IMarkdownRendererService, openLinkFromMarkdown } from '@vswork/platform/markdown/browser/markdownRenderer.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';

import { IHostService } from '@/vs/workbench/services/host/browser/host.js';
import { createWorkbenchDialogOptions } from '@/vs/workbench/browser/parts/dialogs/dialog.js';

export class BrowserDialogHandler extends AbstractDialogHandler {
    private static readonly ALLOWABLE_COMMANDS = new Set([
        'copy',
        'cut',
        'editor.action.selectAll',
        'editor.action.clipboardCopyAction',
        'editor.action.clipboardCutAction',
        'editor.action.clipboardPasteAction'
    ]);

    constructor(
        @ILogService private readonly logService: ILogService,
        @ILayoutService private readonly layoutService: ILayoutService,
        @IKeybindingService private readonly keybindingService: IKeybindingService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IClipboardService private readonly clipboardService: IClipboardService,
        @IOpenerService private readonly openerService: IOpenerService,
        @IMarkdownRendererService
        private readonly markdownRendererService: IMarkdownRendererService,
        @IHostService private readonly hostService: IHostService
    ) {
        super();
    }

    async prompt<T>(prompt: IPrompt<T>): Promise<IAsyncPromptResult<T>> {
        this.logService.trace('DialogService#prompt', prompt.message);

        const buttons = this.getPromptButtons(prompt);

        const { button, checkboxChecked } = await this.doShow(
            prompt.type,
            prompt.message,
            buttons,
            prompt.detail,
            prompt.cancelButton ? buttons.length - 1 : -1 /* Disabled */,
            prompt.checkbox,
            undefined,
            typeof prompt?.custom === 'object' ? prompt.custom : undefined,
            prompt.token
        );

        return this.getPromptResult(prompt, button, checkboxChecked);
    }

    async confirm(confirmation: IConfirmation): Promise<IConfirmationResult> {
        this.logService.trace('DialogService#confirm', confirmation.message);

        const buttons = this.getConfirmationButtons(confirmation);

        const { button, checkboxChecked } = await this.doShow(
            confirmation.type ?? 'question',
            confirmation.message,
            buttons,
            confirmation.detail,
            buttons.length - 1,
            confirmation.checkbox,
            undefined,
            typeof confirmation?.custom === 'object' ? confirmation.custom : undefined,
            confirmation.token
        );

        return { confirmed: button === 0, checkboxChecked };
    }

    async input(input: IInput): Promise<IInputResult> {
        this.logService.trace('DialogService#input', input.message);

        const buttons = this.getInputButtons(input);

        const { button, checkboxChecked, values } = await this.doShow(
            input.type ?? 'question',
            input.message,
            buttons,
            input.detail,
            buttons.length - 1,
            input?.checkbox,
            input.inputs,
            typeof input.custom === 'object' ? input.custom : undefined,
            input.token
        );

        return { confirmed: button === 0, checkboxChecked, values };
    }

    async about(title: string, details: string, detailsToCopy: string): Promise<void> {
        const { button } = await this.doShow(
            Severity.Info,
            title,
            [localize({ key: 'copy', comment: ['&& denotes a mnemonic'] }, '&&Copy'), localize('ok', 'OK')],
            details,
            1
        );

        if (button === 0) {
            this.clipboardService.writeText(detailsToCopy)?.catch(onUnexpectedError);
        }
    }

    /** Default link handler for Markdown rendered within a dialog, see {@link openLinkFromMarkdown}. */
    private defaultMarkdownActionHandler(link: string, mdStr: IMarkdownString): Promise<boolean> {
        return openLinkFromMarkdown(
            this.openerService,
            link,
            mdStr.isTrusted,
            true /* skip URL validation to prevent another dialog from showing which is unsupported */
        );
    }

    private async doShow(
        type: Severity | DialogType | undefined,
        message: string,
        buttons?: string[],
        detail?: string | IMarkdownString,
        cancelId?: number,
        checkbox?: ICheckbox,
        inputs?: IInputElement[],
        customOptions?: ICustomDialogOptions,
        token?: CancellationToken
    ): Promise<IDialogResult> {
        const dialogDisposables = new DisposableStore();

        // A Markdown `detail` is rendered ahead of time into a plain element:
        // the base `Dialog` widget has no Markdown rendering capability of its
        // own (it lives below the platform layer), so it is handed the result
        // via `detailElement` instead of the raw `IMarkdownString`.
        const detailElement =
            typeof detail === 'object'
                ? dialogDisposables.add(
                      this.markdownRendererService.render(detail, {
                          actionHandler: handleAsync((link, mdStr) => this.defaultMarkdownActionHandler(link, mdStr))
                      })
                  ).element
                : undefined;

        const renderBody = customOptions
            ? (parent: HTMLElement) => {
                  parent.classList.add(...(customOptions.classes || []));
                  customOptions.markdownDetails?.forEach((markdownDetail) => {
                      const result = dialogDisposables.add(
                          this.markdownRendererService.render(markdownDetail.markdown, {
                              actionHandler:
                                  markdownDetail.actionHandler?.bind(markdownDetail) ||
                                  handleAsync((link, mdStr) => this.defaultMarkdownActionHandler(link, mdStr))
                          })
                      );
                      parent.appendChild(result.element);
                      result.element.classList.add(...(markdownDetail.classes || []));
                  });
              }
            : undefined;

        const dialog = new Dialog(
            this.layoutService.activeContainer,
            message,
            buttons,
            createWorkbenchDialogOptions(
                {
                    detail: typeof detail === 'string' ? detail : undefined,
                    detailElement,
                    cancelId,
                    type: this.getDialogType(type),
                    renderBody,
                    icon: customOptions?.icon,
                    alignment:
                        customOptions?.alignment === 'vertical'
                            ? DialogContentsAlignment.Vertical
                            : DialogContentsAlignment.Horizontal,
                    disableCloseAction: customOptions?.disableCloseAction,
                    buttonOptions: customOptions?.buttonDetails?.map((detail) => ({ sublabel: detail })),
                    checkboxLabel: checkbox?.label,
                    checkboxChecked: checkbox?.checked,
                    inputs
                },
                this.keybindingService,
                this.layoutService,
                this.hostService,
                BrowserDialogHandler.ALLOWABLE_COMMANDS
            )
        );

        dialogDisposables.add(dialog);

        if (token) {
            dialogDisposables.add(token.onCancellationRequested(() => dialogDisposables.dispose()));
        }

        const result = await dialog.show();
        dialogDisposables.dispose();

        return result;
    }
}

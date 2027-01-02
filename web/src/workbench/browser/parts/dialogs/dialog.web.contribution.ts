/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError, toError } from '@/base/common/errors.js';
import { Lazy } from '@/base/common/lazy.js';
import { Disposable } from '@/base/common/lifecycle.js';
import { IDialogHandler, IDialogResult, IDialogService } from '@/platform/dialogs/common/dialogs.js';
import { IInstantiationService } from '@/platform/instantiation/common/instantiation.js';
import { IProductService } from '@/platform/product/common/productService.js';

import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@/workbench/common/contributions.js';
import { IDialogsModel, IDialogViewItem } from '@/workbench/common/dialogs.js';
import { DialogService } from '@/workbench/services/dialogs/common/dialogService.js';
import { createBrowserAboutDialogDetails } from '@/workbench/browser/parts/dialogs/dialog.js';
import { BrowserDialogHandler } from '@/workbench/browser/parts/dialogs/dialogHandler.js';

export class DialogHandlerContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.dialogHandler';

    private readonly model: IDialogsModel;
    private readonly impl: Lazy<IDialogHandler>;

    private currentDialog: IDialogViewItem | undefined;

    constructor(
        @IDialogService private dialogService: IDialogService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IProductService private productService: IProductService,
    ) {
        super();

        this.impl = new Lazy(() => instantiationService.createInstance(BrowserDialogHandler));
        this.model = (this.dialogService as DialogService).model;

        this._register(
            this.model.onWillShowDialog(() => {
                if (!this.currentDialog) {
                    this.processDialogs()?.catch(onUnexpectedError);
                }
            })
        );

        this.processDialogs()?.catch(onUnexpectedError);
    }

    private async processDialogs(): Promise<void> {
        while (this.model.dialogs.length) {
            this.currentDialog = this.model.dialogs[0];

            let result: IDialogResult | Error | undefined = undefined;
            try {
                if (this.currentDialog.args.confirmArgs) {
                    const args = this.currentDialog.args.confirmArgs;
                    result = await this.impl.value.confirm(args.confirmation);
                } else if (this.currentDialog.args.inputArgs) {
                    const args = this.currentDialog.args.inputArgs;
                    result = await this.impl.value.input(args.input);
                } else if (this.currentDialog.args.promptArgs) {
                    const args = this.currentDialog.args.promptArgs;
                    result = await this.impl.value.prompt(args.prompt);
                } else {
                    const aboutDialogDetails = createBrowserAboutDialogDetails(this.productService);
                    await this.impl.value.about(aboutDialogDetails.title, aboutDialogDetails.details, aboutDialogDetails.detailsToCopy);
                }
            } catch (error) {
                result = toError(error);
            }

            this.currentDialog.close(result);
            this.currentDialog = undefined;
        }
    }
}

registerWorkbenchContribution2(
    DialogHandlerContribution.ID,
    DialogHandlerContribution,
    WorkbenchPhase.BlockStartup // Block to allow for dialogs to show before restore finished
);

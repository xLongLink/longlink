/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerAndCreateHistoryNavigationContext } from '@/vs/platform/history/browser/historyNavigation.js';
import { IContextViewProvider } from '@/ui/base/contextview/contextview.js';
import { FindInput, IFindInputOptions } from '@/ui/base/findinput/findInput.js';
import { IReplaceInputOptions, ReplaceInput } from '@/ui/base/findinput/replaceInput.js';
import { HistoryInputBox, IHistoryInputOptions } from '@/ui/base/inputbox/inputBox.js';

import { IContextKeyService } from '@/vs/platform/contextkey/common/contextkey.js';

export class ContextScopedHistoryInputBox extends HistoryInputBox {
    constructor(
        container: HTMLElement,
        contextViewProvider: IContextViewProvider | undefined,
        options: IHistoryInputOptions,
        @IContextKeyService contextKeyService: IContextKeyService
    ) {
        super(container, contextViewProvider, options);
        const scopedContextKeyService = this._register(contextKeyService.createScoped(this.element));
        this._register(registerAndCreateHistoryNavigationContext(scopedContextKeyService, this));
    }
}

export class ContextScopedFindInput extends FindInput {
    constructor(
        container: HTMLElement | null,
        contextViewProvider: IContextViewProvider,
        options: IFindInputOptions,
        @IContextKeyService contextKeyService: IContextKeyService
    ) {
        super(container, contextViewProvider, options);
        const scopedContextKeyService = this._register(contextKeyService.createScoped(this.inputBox.element));
        this._register(registerAndCreateHistoryNavigationContext(scopedContextKeyService, this.inputBox));
    }
}

export class ContextScopedReplaceInput extends ReplaceInput {
    constructor(
        container: HTMLElement | null,
        contextViewProvider: IContextViewProvider | undefined,
        options: IReplaceInputOptions,
        @IContextKeyService contextKeyService: IContextKeyService,
        showReplaceOptions: boolean = false
    ) {
        super(container, contextViewProvider, showReplaceOptions, options);
        const scopedContextKeyService = this._register(contextKeyService.createScoped(this.inputBox.element));
        this._register(registerAndCreateHistoryNavigationContext(scopedContextKeyService, this.inputBox));
    }
}

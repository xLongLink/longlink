/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { Event } from '@vswork/core/common/event.js';
import Severity from '@vswork/core/common/severity.js';

import {
    IConfirmation,
    IConfirmationResult,
    IDialogService,
    IInputResult,
    IPrompt,
    IPromptBaseButton,
    IPromptResult,
    IPromptResultWithCancel,
    IPromptWithCustomCancel,
    IPromptWithDefaultCancel
} from '../../../../../src/vs/platform/dialogs/common/dialogs.js';

export class TestDialogService implements IDialogService {
    declare readonly _serviceBrand: undefined;

    readonly hasDialog = false;
    readonly onWillShowDialog = Event.None;
    readonly onDidShowDialog = Event.None;

    constructor(
        private defaultConfirmResult: IConfirmationResult | undefined = undefined,
        private defaultPromptResult: IPromptResult<unknown> | undefined = undefined
    ) {}

    private confirmResult: IConfirmationResult | undefined = undefined;
    setConfirmResult(result: IConfirmationResult) {
        this.confirmResult = result;
    }

    confirm(_confirmation: IConfirmation): Promise<IConfirmationResult> {
        return asPromise(() => {
            if (this.confirmResult) {
                const confirmResult = this.confirmResult;
                this.confirmResult = undefined;

                return confirmResult;
            }

            return this.defaultConfirmResult ?? { confirmed: false };
        });
    }

    prompt<T>(prompt: IPromptWithCustomCancel<T>): Promise<IPromptResultWithCancel<T>>;
    prompt<T>(prompt: IPromptWithDefaultCancel<T>): Promise<IPromptResult<T>>;
    prompt<T>(prompt: IPrompt<T>): Promise<IPromptResult<T>>;
    async prompt<T>(
        prompt: IPrompt<T> | IPromptWithCustomCancel<T>
    ): Promise<IPromptResult<T> | IPromptResultWithCancel<T>> {
        if (this.defaultPromptResult) {
            return this.defaultPromptResult as IPromptResult<T>;
        }
        const promptButtons: IPromptBaseButton<T>[] = [...(prompt.buttons ?? [])];
        if (
            prompt.cancelButton &&
            typeof prompt.cancelButton !== 'string' &&
            typeof prompt.cancelButton !== 'boolean'
        ) {
            promptButtons.push(prompt.cancelButton);
        }

        return { result: await promptButtons[0]?.run({ checkboxChecked: false }) };
    }
    async info(message: string, detail?: string): Promise<void> {
        await this.prompt({ type: Severity.Info, message, detail });
    }

    async warn(message: string, detail?: string): Promise<void> {
        await this.prompt({ type: Severity.Warning, message, detail });
    }

    async error(message: string, detail?: string): Promise<void> {
        await this.prompt({ type: Severity.Error, message, detail });
    }
    input(): Promise<IInputResult> {
        return asPromise(() => {
            {
                return { confirmed: true, values: [] };
            }
        });
    }
    async about(): Promise<void> {}
}

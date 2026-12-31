/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Event } from '@vswork/core/common/event.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';
import { LinkedText } from '@vswork/core/common/linkedText.js';
import Severity from '@vswork/core/common/severity.js';
import { compare } from '@vswork/core/common/strings.js';
import { LanguageFeatureRegistry } from '@vswork/editor/common/languageFeatureRegistry.js';
import { Command } from '@vswork/editor/common/languages.js';
import { LanguageSelector } from '@vswork/editor/common/languageSelector.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { IAccessibilityInformation } from '@vswork/platform/accessibility/common/accessibility.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';

export interface ILanguageStatus {
    readonly id: string;
    readonly name: string;
    readonly selector: LanguageSelector;
    readonly severity: Severity;
    readonly label: string | { value: string; shortValue: string };
    /** Strings are literal text. Use LinkedText for explicitly authored links. */
    readonly detail: string | LinkedText;
    readonly busy: boolean;
    readonly source: string;
    readonly command: Command | undefined;
    readonly accessibilityInfo: IAccessibilityInformation | undefined;
}

export interface ILanguageStatusProvider {
    provideLanguageStatus(langId: string, token: CancellationToken): Promise<ILanguageStatus | undefined>;
}

export const ILanguageStatusService = createDecorator<ILanguageStatusService>('ILanguageStatusService');

export interface ILanguageStatusService {
    _serviceBrand: undefined;

    readonly onDidChange: Event<void>;

    addStatus(status: ILanguageStatus): IDisposable;

    getLanguageStatus(model: ITextModel): ILanguageStatus[];
}

export class LanguageStatusServiceImpl implements ILanguageStatusService {
    declare _serviceBrand: undefined;

    private readonly _provider = new LanguageFeatureRegistry<ILanguageStatus>();

    readonly onDidChange = Event.map(this._provider.onDidChange, () => undefined);

    addStatus(status: ILanguageStatus): IDisposable {
        return this._provider.register(status.selector, status);
    }

    getLanguageStatus(model: ITextModel): ILanguageStatus[] {
        return this._provider.ordered(model).sort((a, b) => {
            let res = b.severity - a.severity;
            if (res === 0) {
                res = compare(a.source, b.source);
            }
            if (res === 0) {
                res = compare(a.id, b.id);
            }
            return res;
        });
    }
}

registerSingleton(ILanguageStatusService, LanguageStatusServiceImpl, InstantiationType.Delayed);

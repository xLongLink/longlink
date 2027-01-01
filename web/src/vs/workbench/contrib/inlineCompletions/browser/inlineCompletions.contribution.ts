/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { withoutDuplicates } from '@/vs/base/common/arrays.js';
import { Disposable } from '@/vs/base/common/lifecycle.js';
import { autorun, observableFromEvent } from '@/vs/base/common/observable.js';
import { ILanguageFeaturesService } from '@/vs/editor/common/services/languageFeatures.js';
import {
    inlineCompletionProviderGetMatcher,
    providerIdSchemaUri
} from '@/vs/editor/contrib/inlineCompletions/browser/controller/commands.js';
import { Extensions, IJSONContributionRegistry } from '@/vs/platform/jsonschemas/common/jsonContributionRegistry.js';
import { Registry } from '@/vs/platform/registry/common/platform.js';

import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@/vs/workbench/common/contributions.js';

export class InlineCompletionSchemaContribution extends Disposable implements IWorkbenchContribution {
    public static Id = 'vs.contrib.InlineCompletionSchemaContribution';

    constructor(
        @ILanguageFeaturesService
        private readonly _languageFeaturesService: ILanguageFeaturesService
    ) {
        super();

        const registry = Registry.as<IJSONContributionRegistry>(Extensions.JSONContribution);
        const inlineCompletionsProvider = observableFromEvent(
            this,
            this._languageFeaturesService.inlineCompletionsProvider.onDidChange,
            () => this._languageFeaturesService.inlineCompletionsProvider.allNoModel()
        );

        this._register(
            autorun((reader) => {
                const provider = inlineCompletionsProvider.read(reader);
                registry.registerSchema(
                    providerIdSchemaUri,
                    { enum: withoutDuplicates(provider.flatMap((p) => inlineCompletionProviderGetMatcher(p))) },
                    reader.store
                );
            })
        );
    }
}

registerWorkbenchContribution2(
    InlineCompletionSchemaContribution.Id,
    InlineCompletionSchemaContribution,
    WorkbenchPhase.Eventually
);

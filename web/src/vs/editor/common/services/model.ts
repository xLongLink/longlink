/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@vswork/core/common/event.js';
import { URI } from '@vswork/core/common/uri.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';

import { DocumentRangeSemanticTokensProvider, DocumentSemanticTokensProvider } from '@/vs/editor/common/languages.js';
import { ILanguageSelection } from '@/vs/editor/common/languages/language.js';
import { ITextBufferFactory, ITextModel, ITextModelCreationOptions } from '@/vs/editor/common/model.js';
import { TextModelEditSource } from '@/vs/editor/common/textModelEditSource.js';

export const IModelService = createDecorator<IModelService>('modelService');

export type DocumentTokensProvider = DocumentSemanticTokensProvider | DocumentRangeSemanticTokensProvider;

export interface IModelService {
    readonly _serviceBrand: undefined;

    createModel(
        value: string | ITextBufferFactory,
        languageSelection: ILanguageSelection | null,
        resource?: URI,
        isForSimpleWidget?: boolean
    ): ITextModel;

    updateModel(model: ITextModel, value: string | ITextBufferFactory, reason?: TextModelEditSource): void;

    destroyModel(resource: URI): void;

    getModels(): ITextModel[];

    getCreationOptions(language: string, resource: URI, isForSimpleWidget: boolean): ITextModelCreationOptions;

    getModel(resource: URI): ITextModel | null;

    readonly onModelAdded: Event<ITextModel>;

    readonly onModelRemoved: Event<ITextModel>;

    readonly onModelLanguageChanged: Event<{ readonly model: ITextModel; readonly oldLanguageId: string }>;
}

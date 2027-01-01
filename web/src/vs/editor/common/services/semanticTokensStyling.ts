/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';

import { DocumentRangeSemanticTokensProvider, DocumentSemanticTokensProvider } from '@/vs/editor/common/languages.js';
import { SemanticTokensProviderStyling } from '@/vs/editor/common/services/semanticTokensProviderStyling.js';

export const ISemanticTokensStylingService =
    createDecorator<ISemanticTokensStylingService>('semanticTokensStylingService');

export type DocumentTokensProvider = DocumentSemanticTokensProvider | DocumentRangeSemanticTokensProvider;

export interface ISemanticTokensStylingService {
    readonly _serviceBrand: undefined;

    getStyling(provider: DocumentTokensProvider): SemanticTokensProviderStyling;
}

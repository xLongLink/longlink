/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface IEmbeddedLanguagesMap {
    [scopeName: string]: string;
}

export interface TokenTypesContribution {
    [scopeName: string]: string;
}

export interface ITMSyntaxExtensionPoint {
    language?: string; // undefined if the grammar is only included by other grammars
    scopeName: string;
    path: string;
    embeddedLanguages?: IEmbeddedLanguagesMap;
    tokenTypes?: TokenTypesContribution;
    injectTo?: string[];
    balancedBracketScopes?: string[];
    unbalancedBracketScopes?: string[];
}

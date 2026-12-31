/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as resources from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { LanguageId } from '@vswork/editor/common/encodedTokenAttributes.js';

export interface IValidGrammarDefinition {
    location: URI;
    language?: string;
    scopeName: string;
    embeddedLanguages: IValidEmbeddedLanguagesMap;
    tokenTypes: IValidTokenTypeMap;
    injectTo?: string[];
    balancedBracketSelectors: string[];
    unbalancedBracketSelectors: string[];
    sourceExtensionId?: string;
}

export interface IValidTokenTypeMap {
    [selector: string]: 0 | 1 | 2 | 3;
}

export interface IValidEmbeddedLanguagesMap {
    [scopeName: string]: LanguageId;
}

export class TMScopeRegistry {
    private readonly grammars = new Map<string, IValidGrammarDefinition>();

    public reset(): void {
        this.grammars.clear();
    }

    public register(def: IValidGrammarDefinition): void {
        const existingRegistration = this.grammars.get(def.scopeName);
        if (existingRegistration && !resources.isEqual(existingRegistration.location, def.location)) {
            console.warn(
                `Overwriting grammar scope name to file mapping for scope ${def.scopeName}.\n` +
                    `Old grammar file: ${existingRegistration.location.toString()}.\n` +
                    `New grammar file: ${def.location.toString()}`
            );
        }
        this.grammars.set(def.scopeName, def);
    }

    public getGrammarDefinition(scopeName: string): IValidGrammarDefinition | null {
        return this.grammars.get(scopeName) ?? null;
    }
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Language, Parser, Query } from '@vscode/tree-sitter-wasm';
import { IReader } from '@vswork/core/common/observable.js';

import { ITreeSitterLibraryService } from '@/vs/editor/common/services/treeSitter/treeSitterLibraryService.js';

export class StandaloneTreeSitterLibraryService implements ITreeSitterLibraryService {
    readonly _serviceBrand: undefined;

    getParserClass(): Promise<typeof Parser> {
        return Promise.reject(new Error('not implemented in StandaloneTreeSitterLibraryService'));
    }

    supportsLanguage(_languageId: string, _reader: IReader | undefined): boolean {
        return false;
    }

    getLanguage(
        _languageId: string,
        _ignoreSupportsCheck: boolean,
        _reader: IReader | undefined
    ): Language | undefined {
        return undefined;
    }

    getLanguagePromise(_languageId: string): Promise<Language | undefined> {
        return Promise.resolve(undefined);
    }

    getInjectionQueries(_languageId: string, _reader: IReader | undefined): Query | null | undefined {
        return null;
    }

    getHighlightingQueries(_languageId: string, _reader: IReader | undefined): Query | null | undefined {
        return null;
    }

    createQuery(_language: Language, _querySource: string): Promise<Query> {
        throw new Error('not implemented in StandaloneTreeSitterLibraryService');
    }
}

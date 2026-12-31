/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '@vswork/core/common/uri.js';

import { StringEdit } from '../../../../../src/vs/editor/common/core/edits/stringEdit.js';
import { IRange } from '../../../../../src/vs/editor/common/core/range.js';
import { IDocumentDiff, IDocumentDiffProviderOptions } from '../../../../../src/vs/editor/common/diff/documentDiffProvider.js';
import { IChange } from '../../../../../src/vs/editor/common/diff/legacyLinesDiffComputer.js';
import { IColorInformation, IInplaceReplaceSupportResult, TextEdit } from '../../../../../src/vs/editor/common/languages.js';
import {
    DiffAlgorithmName,
    IEditorWorkerService,
    IStringDiffOptions,
    IStringEditFromDiff,
    IUnicodeHighlightsResult
} from '../../../../../src/vs/editor/common/services/editorWorker.js';
import { SectionHeader } from '../../../../../src/vs/editor/common/services/findSectionHeaders.js';

export class TestEditorWorkerService implements IEditorWorkerService {
    declare readonly _serviceBrand: undefined;

    canComputeUnicodeHighlights(_uri: URI): boolean {
        return false;
    }
    computedUnicodeHighlights(_uri: URI): Promise<IUnicodeHighlightsResult> {
        return Promise.resolve({
            ranges: [],
            hasMore: false,
            ambiguousCharacterCount: 0,
            invisibleCharacterCount: 0,
            nonBasicAsciiCharacterCount: 0
        });
    }
    computeDiff(
        _original: URI,
        _modified: URI,
        _options: IDocumentDiffProviderOptions,
        _algorithm: DiffAlgorithmName
    ): Promise<IDocumentDiff | null> {
        return Promise.resolve(null);
    }
    canComputeDirtyDiff(_original: URI, _modified: URI): boolean {
        return false;
    }
    computeDirtyDiff(_original: URI, _modified: URI, _ignoreTrimWhitespace: boolean): Promise<IChange[] | null> {
        return Promise.resolve(null);
    }
    computeMoreMinimalEdits(_resource: URI, _edits: TextEdit[] | null | undefined): Promise<TextEdit[] | undefined> {
        return Promise.resolve(undefined);
    }
    computeHumanReadableDiff(_resource: URI, _edits: TextEdit[] | null | undefined): Promise<TextEdit[] | undefined> {
        return Promise.resolve(undefined);
    }
    canComputeWordRanges(_resource: URI): boolean {
        return false;
    }
    computeWordRanges(_resource: URI, _range: IRange): Promise<{ [word: string]: IRange[] } | null> {
        return Promise.resolve(null);
    }
    canNavigateValueSet(_resource: URI): boolean {
        return false;
    }
    navigateValueSet(_resource: URI, _range: IRange, _up: boolean): Promise<IInplaceReplaceSupportResult | null> {
        return Promise.resolve(null);
    }
    findSectionHeaders(_uri: URI): Promise<SectionHeader[]> {
        return Promise.resolve([]);
    }
    computeDefaultDocumentColors(_uri: URI): Promise<IColorInformation[] | null> {
        return Promise.resolve(null);
    }

    computeStringEditFromDiff(
        _original: string,
        _modified: string,
        _options: IStringDiffOptions,
        _algorithm: DiffAlgorithmName
    ): Promise<StringEdit> {
        throw new Error('Method not implemented.');
    }

    computeStringEditFromDiffWithMetadata(
        _original: string,
        _modified: string,
        _options: IStringDiffOptions,
        _algorithm: DiffAlgorithmName
    ): Promise<IStringEditFromDiff> {
        throw new Error('Method not implemented.');
    }
}

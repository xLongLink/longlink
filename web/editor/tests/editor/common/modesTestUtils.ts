/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { MetadataConsts, StandardTokenType } from '../../../../src/vs/editor/common/encodedTokenAttributes.js';
import { createScopedLineTokens, ScopedLineTokens } from '../../../../src/vs/editor/common/languages/supports.js';
import { LanguageIdCodec } from '../../../../src/vs/editor/common/services/languagesRegistry.js';
import { LineTokens } from '../../../../src/vs/editor/common/tokens/lineTokens.js';

export interface TokenText {
    text: string;
    type: StandardTokenType;
}

export function createFakeScopedLineTokens(rawTokens: TokenText[]): ScopedLineTokens {
    const tokens = new Uint32Array(rawTokens.length << 1);
    let line = '';

    for (let i = 0, len = rawTokens.length; i < len; i++) {
        const rawToken = rawTokens[i];

        const startOffset = line.length;
        const metadata = (rawToken.type << MetadataConsts.TOKEN_TYPE_OFFSET) >>> 0;

        tokens[i << 1] = startOffset;
        tokens[(i << 1) + 1] = metadata;
        line += rawToken.text;
    }

    LineTokens.convertToEndOffset(tokens, line.length);
    return createScopedLineTokens(new LineTokens(tokens, line, new LanguageIdCodec()), 0);
}

/* SPDX-License-Identifier: MIT */

import { join } from 'node:path';
import { expect, test } from 'bun:test';
import * as onig from 'vscode-oniguruma';
import * as textmate from 'vscode-textmate';

import { URI } from '@vswork/core/common/uri.js';

import { builtinLanguages } from '../../../../../../src/vs/workbench/services/language/common/builtinLanguages.js';
import { TMGrammarFactory } from '../../../../../../src/vs/workbench/services/textMate/common/TMGrammarFactory.js';

test('built-in grammars load and tokenize nested and multiline language constructs', async () => {
    await onig.loadWASM(await Bun.file(require.resolve('vscode-oniguruma/release/onig.wasm')).arrayBuffer());
    const definitions = builtinLanguages.flatMap(({ folder, grammars }) => grammars.map(grammar => ({
        location: URI.file(join(import.meta.dirname, '../../../../../../src/vs/workbench/services/language/media', folder, grammar.path)),
        language: grammar.language,
        scopeName: grammar.scopeName,
        injectTo: grammar.injectTo,
        embeddedLanguages: {},
        tokenTypes: {},
        balancedBracketSelectors: grammar.balancedBracketScopes ?? ['*'],
        unbalancedBracketSelectors: grammar.unbalancedBracketScopes ?? []
    })));
    const factory = new TMGrammarFactory({
        readFile: uri => Bun.file(uri.fsPath).text(),
        logTrace() {},
        logError(message, cause) { throw new Error(message, { cause }); }
    }, definitions, textmate, Promise.resolve(onig));
    try {
        for (const { language } of definitions) {
            if (language) expect((await factory.createGrammar(language, 1)).grammar).not.toBeNull();
        }
        const { grammar: ts } = await factory.createGrammar('typescript', 1);
        const first = ts!.tokenizeLine('/* comment', textmate.INITIAL);
        const second = ts!.tokenizeLine('still comment */ const n = 42;', first.ruleStack);
        expect(second.tokens[0].scopes).toContain('comment.block.ts');
        expect(second.tokens.at(-1)!.scopes).not.toContain('comment.block.ts');
        const { grammar: html } = await factory.createGrammar('html', 1);
        const line = '<script>const x = "value";</script>';
        const tokens = html!.tokenizeLine(line, textmate.INITIAL).tokens;
        const value = tokens.find(t => t.startIndex <= line.indexOf('value') && t.endIndex > line.indexOf('value'));
        expect(value?.scopes).toContain('string.quoted.double.js');
    } finally {
        factory.dispose();
    }
});

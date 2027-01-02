// @vitest-environment happy-dom

import { expect, test } from 'bun:test';

import { CancellationToken } from '@/base/common/cancellation.js';
import { DisposableStore } from '@/base/common/lifecycle.js';
import { URI } from '@/base/common/uri.js';
import { Position } from '@/editor/common/core/position.js';
import { Range } from '@/editor/common/core/range.js';
import { LanguageFeatureRegistry } from '@/editor/common/languageFeatureRegistry.js';
import type { ReferenceProvider } from '@/editor/common/languages.js';
import { getReferencesAtPosition } from '@/editor/contrib/gotoSymbol/browser/goToSymbol.js';
import { createTextModel } from '@web/tests/editor/editor/common/testTextModel.js';

test('compact references keep the sole usage across URI schemes', async () => {
    using store = new DisposableStore();
    const model = store.add(createTextModel('x', null, {}, URI.file('/source.ts')));
    const registry = new LanguageFeatureRegistry<ReferenceProvider>();
    const declaration = { uri: model.uri, range: new Range(1, 1, 1, 2) };
    const usage = { uri: URI.parse('vscode-chat-code-block:/usage'), range: new Range(2, 1, 2, 2) };
    store.add(
        registry.register('*', {
            provideReferences: (_model, _position, context) =>
                context.includeDeclaration ? [declaration, usage] : [usage]
        })
    );

    const references = await getReferencesAtPosition(
        registry,
        model,
        new Position(1, 1),
        true,
        false,
        CancellationToken.None
    );

    expect(references).toEqual([usage]);
});

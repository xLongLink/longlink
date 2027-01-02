import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { Language, Parser, Query } from '@vscode/tree-sitter-wasm';
import { DisposableStore, toDisposable } from '@/base/common/lifecycle.js';
import { constObservable, observableValue, waitForState } from '@/base/common/observable.js';
import { setTimeout0 } from '@/base/common/platform.js';
import { Range } from '@/editor/common/core/range.js';
import { TreeSitterSyntaxTokenBackend } from '@/editor/common/model/tokens/treeSitter/treeSitterSyntaxTokenBackend.js';
import { ITreeSitterLibraryService } from '@/editor/common/services/treeSitter/treeSitterLibraryService.js';
import { ITreeSitterThemeService } from '@/editor/common/services/treeSitter/treeSitterThemeService.js';
import { ITelemetryService } from '@/platform/telemetry/common/telemetry.js';
import { NullTelemetryService } from '@/platform/telemetry/common/telemetryUtils.js';
import { createModelServices, instantiateTextModel } from '@web/tests/editor/editor/common/testTextModel.js';

test('Tree-sitter waits for queries, highlights and inspects the same captures, and releases its parser once', async () => {
    await Parser.init();
    const grammar = import.meta.resolveSync('@vscode/tree-sitter-wasm/wasm/tree-sitter-javascript.wasm');
    const language = await Language.load(grammar);
    const query = new Query(language, '(identifier) @variable');
    const store = new DisposableStore();
    store.add(toDisposable(() => query.delete()));
    const services = createModelServices(store);
    const model = store.add(instantiateTextModel(services, 'const value = 1;'));
    const ready = observableValue('ready', false);
    const requested = Promise.withResolvers<void>();
    let created = 0;
    let deleted = 0;
    class TrackedParser extends Parser {
        constructor() {
            super();
            created++;
        }
        override delete() {
            deleted++;
            super.delete();
        }
    }
    services.stub(ITelemetryService, NullTelemetryService);
    services.stub(ITreeSitterLibraryService, {
        getParserClass: async () => TrackedParser,
        getLanguage: () => language,
        getInjectionQueries: (_, reader) => {
            requested.resolve();
            return ready.read(reader) ? null : undefined;
        },
        getHighlightingQueries: () => query
    });
    services.stub(ITreeSitterThemeService, {
        onChange: constObservable(undefined),
        findMetadata: (scopes) => (scopes.includes('variable') ? 42 : 0)
    });

    try {
        const backend = store.add(
            services.createInstance(
                TreeSitterSyntaxTokenBackend,
                constObservable('javascript'),
                { encodeLanguageId: () => 1, decodeLanguageId: () => 'javascript' },
                model,
                constObservable([])
            )
        );
        await requested.promise;
        assert.equal(created, 0);
        ready.set(true, undefined);
        const tree = await waitForState(backend.tree);
        await waitForState(tree.tree);
        const tokens = backend.tokenizationImpl.get();
        assert.ok(tokens);
        assert.deepEqual(tokens.captureAtPosition(1, 9).map((c) => c.text), ['value']);
        assert.deepEqual(tokens.captureAtRangeTree(new Range(1, 1, 1, 6)), []);
        assert.deepEqual(tokens.tokenizeEncodedInstrumented(1)?.result, new Uint32Array([6, 0, 11, 42, 16, 0]));

        ready.set(false, undefined);
        assert.equal(created, 1);
        assert.equal(deleted, 1);

        ready.set(true, undefined);
        const pending = backend.tree.get();
        assert.ok(pending);
        backend.dispose();
        await new Promise<void>((resolve) => setTimeout0(resolve));
        assert.equal(pending.tree.get(), undefined);
        assert.equal(created, 2);
        assert.equal(deleted, 2);
    } finally {
        store.dispose();
    }
});

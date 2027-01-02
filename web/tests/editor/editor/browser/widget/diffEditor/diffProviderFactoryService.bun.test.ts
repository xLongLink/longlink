import { afterEach, expect, test } from 'bun:test';

import { CancellationToken } from '@/base/common/cancellation.js';
import { DisposableStore } from '@/base/common/lifecycle.js';
import { URI } from '@/base/common/uri.js';
import { WorkerBasedDiffProviderFactoryService } from '@/editor/browser/widget/diffEditor/diffProviderFactoryService.js';
import { IEditorWorkerService } from '@/editor/common/services/editorWorker.js';
import { IConfigurationService } from '@/platform/configuration/common/configuration.js';
import { InstantiationService } from '@/platform/instantiation/common/instantiationService.js';
import { ServiceCollection } from '@/platform/instantiation/common/serviceCollection.js';
import { ITelemetryService } from '@/platform/telemetry/common/telemetry.js';
import { NullTelemetryService } from '@/platform/telemetry/common/telemetryUtils.js';
import { upcastPartial } from '@web/tests/editor/core/common/mock.js';
import { createTextModel } from '@web/tests/editor/editor/common/testTextModel.js';
import { TestConfigurationService } from '@web/tests/editor/platform/configuration/common/testConfigurationService.js';

const disposables = new DisposableStore();
afterEach(() => disposables.clear());

function comparison(
    originalUri: string,
    modifiedUri: string,
    text: string,
    computeDiff: IEditorWorkerService['computeDiff']
) {
    const original = disposables.add(createTextModel(text, null, {}, URI.parse(originalUri)));
    const modified = disposables.add(createTextModel(text, null, {}, URI.parse(modifiedUri)));
    const services = new ServiceCollection(
        [IEditorWorkerService, upcastPartial<IEditorWorkerService>({ computeDiff })],
        [ITelemetryService, NullTelemetryService],
        [IConfigurationService, new TestConfigurationService()]
    );
    const factory = new WorkerBasedDiffProviderFactoryService(disposables.add(new InstantiationService(services)));
    const options = { ignoreTrimWhitespace: false, computeMoves: false, maxComputationTimeMs: 1000 };
    const defaultProvider = factory.createDiffProvider({});
    function compare(provider = defaultProvider) {
        return provider.computeDiff(original, modified, options, CancellationToken.None);
    }
    return { modified, compare, factory };
}

const identical = { identical: true, quitEarly: false, changes: [], moves: [] };

test.each(['content', ''])('workspace comparison requires a live IDE even for unchanged "%s"', async (text) => {
    let connected = true;
    const { compare } = comparison('vswork-git:/a', 'vswork:/a', text, async () => (connected ? identical : null));
    expect((await compare()).identical).toBe(true);

    connected = false;

    await expect(compare()).rejects.toThrow('no diff result available');
});

test('an IDE-reported addition renders the whole file without sending its contents back', async () => {
    const { modified, compare } = comparison('vswork-git:/added?empty', 'vswork:/added', '', async () => {
        throw new Error('Unexpected comparison request');
    });
    modified.setValue('first\nsecond');

    const result = await compare();

    expect(result.identical).toBe(false);
    expect(result.changes).toHaveLength(1);
    expect(result.changes[0].modified).toMatchObject({ startLineNumber: 1, endLineNumberExclusive: 3 });
});

test('undo does not reuse a local diff computed after an edit during worker sync', async () => {
    const { modified, compare } = comparison('inmemory:/a', 'inmemory:/b', 'content', async () => {
        await Promise.resolve();
        return { ...identical, identical: modified.getValue() === 'content' };
    });

    const pending = compare();
    modified.pushEditOperations(null, [{ range: modified.getFullModelRange(), text: 'edited' }], () => null);
    expect((await pending).identical).toBe(false);
    expect((await compare()).identical).toBe(false);
    await modified.undo();

    expect(modified.getValue()).toBe('content');
    expect((await compare()).identical).toBe(true);
});

test('separate providers reuse local results only for the same algorithm', async () => {
    const algorithms: string[] = [];
    const { compare, factory } = comparison('inmemory:/a', 'inmemory:/b', 'content', async (_a, _b, _options, algorithm) => {
        algorithms.push(algorithm);
        return identical;
    });

    await compare();
    await compare(factory.createDiffProvider({ diffAlgorithm: 'legacy' }));
    await compare(factory.createDiffProvider({ diffAlgorithm: 'advanced-wasm' }));

    expect(algorithms).toEqual(['advanced-wasm', 'legacy']);
});

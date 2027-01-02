import { afterAll, afterEach, expect, mock, test, vi } from 'bun:test';
import { Window } from 'happy-dom';
import { CancellationToken, CancellationTokenSource } from '@/base/common/cancellation';
import { isCancellationError } from '@/base/common/errors';
import { Event } from '@/base/common/event';
import { autorun } from '@/base/common/observable';
import { URI } from '@/base/common/uri';
import { Position } from '@/editor/common/core/position';
import { Range } from '@/editor/common/core/range';
import { CompletionTriggerKind } from '@/editor/common/languages';
import type { ILanguageConfigurationService } from '@/editor/common/languages/languageConfigurationRegistry';
import type { ITextModel } from '@/editor/common/model';
import { EditorWorker } from '@/editor/common/services/editorWebWorker';
import { LanguageFeaturesService } from '@/editor/common/services/languageFeaturesService';
import type { IModelService } from '@/editor/common/services/model';
import type { ITextResourceConfigurationService } from '@/editor/common/services/textResourceConfiguration';
import { NullLogService } from '@/platform/log/common/log';
import type { IConfigurationService } from '@/platform/configuration/common/configuration';
import type { IWebWorkerService } from '@/platform/webWorker/browser/webWorkerService';
import { Connection } from '@/workbench/services/remote/browser/connection';

const window = new Window();
vi.stubGlobal('window', window);
vi.stubGlobal('document', window.document);
vi.stubGlobal('HTMLElement', window.HTMLElement);
vi.stubGlobal('customElements', window.customElements);
afterAll(() => {
    vi.unstubAllGlobals();
    window.close();
});
const { EditorWorkerService } = await import('@/editor/browser/services/editorWorkerService');
const { MergeDiffComputer } = await import('@/workbench/contrib/mergeEditor/browser/model/diffComputer');

function model(resource: string, text: string) {
    return {
        uri: URI.parse(resource),
        getLanguageId: () => 'plaintext',
        getValue: () => text,
        getValueInRange: () => text,
        getOffsetAt: () => 0,
        getLinesContent: () => [text],
        getEOL: () => '\n',
        getWordAtPosition: () => null,
        getVersionId: () => 1,
        isDisposed: () => false,
        isTooLargeForSyncing: () => false,
        onDidChangeContent: Event.None,
        onWillDispose: Event.None
    } as unknown as ITextModel;
}

const original = model('vswork-git://ide/project/a', 'revision');
const modified = model('vswork://ide/project/a', 'project');
const target = model('untitled:/a', 'local');
const other = model('untitled:/b', 'other');
const sample = model('vswork://samples/longlink/index.html', 'demo');
const models = [original, modified, target, other, sample];
const features = new LanguageFeaturesService();
const createWorkerClient = mock(() => {
    const proxy = new EditorWorker();
    return { proxy, dispose: () => proxy.dispose() };
});
let service: InstanceType<typeof EditorWorkerService>;

function setup(wordBasedSuggestions = 'allDocuments') {
    service = new EditorWorkerService(
        {
            getModel: (uri: URI) => models.find(model => model.uri === uri),
            getModels: () => models,
            onModelRemoved: Event.None
        } as unknown as IModelService,
        { getValue: () => wordBasedSuggestions } as unknown as ITextResourceConfigurationService,
        new NullLogService(),
        { getLanguageConfiguration: () => ({ getWordDefinition: () => /\w+/g }) } as unknown as ILanguageConfigurationService,
        features,
        { createWorkerClient } as unknown as IWebWorkerService
    );
}

afterEach(() => {
    service.dispose();
    createWorkerClient.mockClear();
});

function diff() {
    return service.computeDiff(original.uri, modified.uri, {
        computeMoves: false, ignoreTrimWhitespace: false, maxComputationTimeMs: 1000
    }, 'advanced');
}

test.each(['edited', 'disposed', 'reconnected'])('cancels a superseded IDE diff: %s', async reason => {
    setup();
    service.workspaceDiff = async () => reason === 'reconnected' ? undefined : { changes: [], moves: [], quitEarly: false };

    const pending = diff();
    const change = reason === 'edited' ? vi.spyOn(modified, 'getVersionId').mockReturnValue(2)
        : reason === 'disposed' ? vi.spyOn(original, 'isDisposed').mockReturnValue(true) : undefined;
    try {
        expect(await pending.catch(isCancellationError)).toBe(true);
        expect(createWorkerClient).not.toHaveBeenCalled();
    } finally {
        change?.mockRestore();
    }
});

test('oversized IDE comparisons finish early and preserve the requested edit', async () => {
    setup();
    const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch(req, server) {
            if (server.upgrade(req)) return;
            return new Response(null, { status: 413 });
        },
        websocket: { message(ws) { ws.send('{"entries":[]}'); } }
    });
    const closed = Promise.withResolvers<void>();
    const socket = new Connection(server.url.origin, { workspace: 'project', token: 'test' }, () => closed.resolve());
    service.workspaceDiff = input => socket.diff(input);
    const text = '界'.repeat(6 * 1024 * 1024);
    using left = vi.spyOn(original, 'getValue');
    using right = vi.spyOn(modified, 'getValue');
    left.mockReturnValue(text);
    right.mockReturnValue(text);
    const edits = [{ range: new Range(1, 1, 1, 8), text: 'x'.repeat(16 * 1024 * 1024) }];
    try {
        await socket.initial;

        const result = await diff();
        const replacement = await service.computeMoreMinimalEdits(modified.uri, edits);

        expect(result).toEqual({ identical: false, quitEarly: true, changes: [], moves: [] });
        expect(replacement).toBe(edits);
        expect(createWorkerClient).not.toHaveBeenCalled();
    } finally {
        socket.close();
        await closed.promise;
        await server.stop(true);
    }
});

test('unsyncable models produce an incomplete comparison and no dirty diff', async () => {
    setup();
    service.workspaceDiff = mock(async () => undefined);
    using large = vi.spyOn(modified, 'isTooLargeForSyncing');
    large.mockReturnValue(true);

    const merge = new MergeDiffComputer(service, {
        getValue: () => 'advanced', onDidChangeConfiguration: Event.None
    } as unknown as IConfigurationService);
    let comparison!: ReturnType<typeof merge.computeDiff>;
    const observer = autorun(reader => { comparison = merge.computeDiff(original, modified, reader); });
    observer.dispose();
    expect((await comparison).diffs).toBeNull();
    const result = await diff();
    const dirty = await service.computeDirtyDiff(original.uri, modified.uri, false);

    expect(result).toMatchObject({ identical: false, quitEarly: true });
    expect(dirty).toBeNull();
    expect(service.workspaceDiff).not.toHaveBeenCalled();
    expect(createWorkerClient).not.toHaveBeenCalled();
});

test('propagates IDE diff failures', async () => {
    setup();
    const failure = new Error('Workspace disconnected.');
    service.workspaceDiff = async () => { throw failure; };

    await expect(diff()).rejects.toBe(failure);
});

function complete(model: ITextModel, column = 1, token = CancellationToken.None) {
    const [provider] = features.completionProvider.all(model);
    return provider.provideCompletionItems(model, new Position(1, column),
        { triggerKind: CompletionTriggerKind.Invoke }, token);
}

test('concurrent failed pings share one fallback with a fresh model snapshot', async () => {
    setup('currentDocument');
    const proxy = new EditorWorker();
    const dispose = mock(() => proxy.dispose());
    createWorkerClient.mockReturnValueOnce({ proxy, dispose });
    await complete(target);
    using ping = vi.spyOn(proxy, '$ping');
    ping.mockRejectedValue(new Error('worker stopped'));
    using snapshot = vi.spyOn(target, 'getLinesContent');
    snapshot.mockReturnValue(['updated']);

    const results = await Promise.all([complete(target), complete(target)]);

    expect(ping).toHaveBeenCalledTimes(2);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(snapshot).toHaveBeenCalledTimes(1);
    for (const result of results) {
        expect(result?.suggestions.map(item => item.label)).toEqual(['updated']);
    }
    expect(proxy.getModels()).toHaveLength(0);
});

test.each(['resolve', 'reject'] as const)('disposal cancels a pending ping even if it later settles: %s', async outcome => {
    setup('currentDocument');
    const proxy = new EditorWorker();
    const started = Promise.withResolvers<void>();
    const ping = Promise.withResolvers<string>();
    proxy.$ping = () => {
        started.resolve();
        return ping.promise;
    };
    createWorkerClient.mockReturnValueOnce({ proxy, dispose: () => proxy.dispose() });
    using snapshot = vi.spyOn(target, 'getLinesContent');
    const pending = complete(target);
    await started.promise;

    service.dispose();
    if (outcome === 'resolve') ping.resolve('pong');
    else ping.reject(new Error('worker stopped'));

    expect(await Promise.resolve(pending).catch(isCancellationError)).toBe(true);
    expect(snapshot).not.toHaveBeenCalled();
});

test.each([modified, target])('inserts to the cursor and replaces the whole word in $uri', async document => {
    setup();
    service.workspaceWords = async () => new Set(['other']);
    const word = vi.spyOn(document, 'getWordAtPosition').mockReturnValue({
        word: document.getValue(), startColumn: 1, endColumn: document.getValue().length + 1
    });
    try {
        const result = await complete(document, 3);

        expect(result?.suggestions.find(item => item.label === 'other')?.range).toEqual({
            insert: new Range(1, 1, 1, 3),
            replace: new Range(1, 1, 1, document === modified ? 8 : 6)
        });
    } finally {
        word.mockRestore();
    }
});

test('disabled suggestions skip both word sources', async () => {
    setup('off');
    const words = mock(async () => new Set(['unused']));
    service.workspaceWords = words;

    expect(await complete(modified)).toBeUndefined();
    expect(await complete(target)).toBeUndefined();
    expect(words).not.toHaveBeenCalled();
    expect(createWorkerClient).not.toHaveBeenCalled();
});

test('a real samples host forwards cancellation to the IDE and drops late suggestions', async () => {
    setup('currentDocument');
    service.workspaceDiff = async () => undefined;
    const source = new CancellationTokenSource();
    const words = mock(async () => new Set(['late']));
    service.workspaceWords = words;

    const pending = complete(sample, 1, source.token);
    source.cancel();

    expect(await pending).toBeUndefined();
    expect(words).toHaveBeenCalledWith(sample, 'currentDocument', undefined, source.token);
    expect(createWorkerClient).not.toHaveBeenCalled();
    source.dispose();
});

test.each(['currentDocument', 'matchingDocuments', 'allDocuments'])('never falls back to local words without an IDE adapter: %s', async mode => {
    setup(mode);

    expect(await complete(modified)).toBeUndefined();
    expect(await complete(original)).toBeUndefined();
    expect(createWorkerClient).not.toHaveBeenCalled();
});

test.each(['matchingDocuments', 'allDocuments'])('only suggests local words to local documents: %s', async mode => {
    setup(mode);
    service.workspaceDiff = async () => undefined;

    const result = await complete(target);

    expect(result?.suggestions.map(item => item.label)).toEqual(['local', 'other']);
});

test('the in-memory demo still offers words from the current document', async () => {
    setup('currentDocument');

    const result = await complete(sample);

    expect(result?.suggestions.map(item => item.label)).toEqual(['demo']);
});

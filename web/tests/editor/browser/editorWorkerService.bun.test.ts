import { afterAll, afterEach, expect, mock, test, vi } from 'bun:test';
import { Window } from 'happy-dom';
import { CancellationToken } from '@/base/common/cancellation';
import { isCancellationError } from '@/base/common/errors';
import { Event } from '@/base/common/event';
import { URI } from '@/base/common/uri';
import { Position } from '@/editor/common/core/position';
import { CompletionTriggerKind } from '@/editor/common/languages';
import type { ILanguageConfigurationService } from '@/editor/common/languages/languageConfigurationRegistry';
import type { ITextModel } from '@/editor/common/model';
import { EditorWorker } from '@/editor/common/services/editorWebWorker';
import { LanguageFeaturesService } from '@/editor/common/services/languageFeaturesService';
import type { IModelService } from '@/editor/common/services/model';
import type { ITextResourceConfigurationService } from '@/editor/common/services/textResourceConfiguration';
import { NullLogService } from '@/platform/log/common/log';
import type { IWebWorkerService } from '@/platform/webWorker/browser/webWorkerService';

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

function model(resource: string, text: string) {
    return {
        uri: URI.parse(resource),
        getLanguageId: () => 'plaintext',
        getValue: () => text,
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
        { getValue: () => ({ wordBasedSuggestions }) } as unknown as ITextResourceConfigurationService,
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

test('propagates IDE diff failures', async () => {
    setup();
    const failure = new Error('Workspace disconnected.');
    service.workspaceDiff = async () => { throw failure; };

    await expect(diff()).rejects.toBe(failure);
});

function complete(model: ITextModel) {
    const [provider] = features.completionProvider.all(model);
    return provider.provideCompletionItems(model, new Position(1, 1),
        { triggerKind: CompletionTriggerKind.Invoke }, CancellationToken.None);
}

test.each(['currentDocument', 'matchingDocuments', 'allDocuments'])('skips IDE word completions: %s', async mode => {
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

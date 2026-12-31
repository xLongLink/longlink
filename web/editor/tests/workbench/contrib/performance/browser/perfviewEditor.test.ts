/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Emitter, Event } from '@vswork/core/common/event.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ICodeEditorService } from '@vswork/editor/browser/services/codeEditorService.js';
import { ILanguageSelection, ILanguageService } from '@vswork/editor/common/languages/language.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';

import { PerfModelContentProvider } from '../../../../../../src/vs/workbench/contrib/performance/browser/perfviewEditor.js';
import { ITerminalService } from '../../../../../../src/vs/workbench/contrib/terminal/browser/terminal.js';
import { IExtensionService } from '../../../../../../src/vs/workbench/services/extensions/common/extensions.js';
import { ILifecycleService } from '../../../../../../src/vs/workbench/services/lifecycle/common/lifecycle.js';
import { IRemoteAgentService } from '../../../../../../src/vs/workbench/services/remote/common/remoteAgentService.js';
import { ITimerService } from '../../../../../../src/vs/workbench/services/timer/browser/timerService.js';

suite('PerfModelContentProvider', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('discards listeners for a disposed model', async () => {
        function track<T>(emitter: Emitter<T>): Event<T> {
            return (listener, thisArgs) => store.add(emitter.event(listener, thisArgs));
        }
        const languages: Emitter<string>[] = [];
        const modelStates: Array<{ disposed: boolean }> = [];
        const modelService = {
            getModel: () => null,
            createModel: () => {
                const state = { disposed: false };
                modelStates.push(state);
                return { isDisposed: () => state.disposed, setLanguage: () => {} } as unknown as ITextModel;
            }
        } as unknown as IModelService;
        const languageService = {
            createById: () => {
                const emitter = store.add(new Emitter<string>());
                languages.push(emitter);
                return { languageId: 'markdown', onDidChange: track(emitter) } as ILanguageSelection;
            }
        } as unknown as ILanguageService;
        let statusDisconnects = 0;
        const extensionStatusEmitter = store.add(new Emitter({ onDidRemoveLastListener: () => statusDisconnects++ }));
        const extensionService = {
            onDidChangeExtensionsStatus: track(extensionStatusEmitter),
            whenInstalledExtensionsRegistered: () => Promise.resolve(true)
        } as unknown as IExtensionService;
        const neverReady = new Promise<boolean>(() => {});
        const provider = new PerfModelContentProvider(
            modelService,
            languageService,
            { setTransientModelProperty: () => {} } as unknown as ICodeEditorService,
            { when: () => Promise.resolve() } as unknown as ILifecycleService,
            { whenReady: () => neverReady } as unknown as ITimerService,
            extensionService,
            {} as IProductService,
            { getConnection: () => undefined } as unknown as IRemoteAgentService,
            { whenConnected: Promise.resolve() } as unknown as ITerminalService
        );

        await provider.provideTextContent(URI.parse('perf:Startup Performance'));
        assert.ok(languages[0].hasListeners());
        assert.ok(extensionStatusEmitter.hasListeners());

        modelStates[0].disposed = true;
        await provider.provideTextContent(URI.parse('perf:Startup Performance'));
        assert.strictEqual(languages[0].hasListeners(), false);
        assert.ok(languages[1].hasListeners());
        assert.strictEqual(statusDisconnects, 1);
        assert.ok(extensionStatusEmitter.hasListeners());
    });
});

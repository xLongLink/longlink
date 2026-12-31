/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Schemas } from '@vswork/core/common/network.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import { IMarkerService } from '@vswork/platform/markers/common/markers.js';
import { ITerminalCapabilityStore } from '@vswork/platform/terminal/common/capabilities/capabilities.js';
import { TerminalCapabilityStore } from '@vswork/platform/terminal/common/capabilities/terminalCapabilityStore.js';
import { GeneralShellType } from '@vswork/platform/terminal/common/terminal.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import * as sinon from 'sinon';

import {
    createTerminalLanguageVirtualUri,
    LspTerminalModelContentProvider
} from '../../../../../../../src/vs/workbench/contrib/terminalContrib/suggest/browser/lspTerminalModelContentProvider.js';
import { VSCODE_LSP_TERMINAL_PROMPT_TRACKER } from '../../../../../../../src/vs/workbench/contrib/terminalContrib/suggest/browser/lspTerminalUtil.js';

suite('LspTerminalModelContentProvider', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    let instantiationService: TestInstantiationService;
    let capabilityStore: ITerminalCapabilityStore;
    let textModelService: ITextModelService;
    let modelService: IModelService;
    let mockTextModel: ITextModel;
    let lspTerminalModelContentProvider: LspTerminalModelContentProvider;
    let virtualTerminalDocumentUri: URI;
    let setValueSpy: sinon.SinonStub;
    let getValueSpy: sinon.SinonStub;

    setup(() => {
        instantiationService = store.add(new TestInstantiationService());
        capabilityStore = store.add(new TerminalCapabilityStore());
        virtualTerminalDocumentUri = URI.from({ scheme: 'vscodeTerminal', path: '/terminal1.py' });

        // Create stubs for the mock text model methods
        setValueSpy = sinon.stub();
        getValueSpy = sinon.stub();

        mockTextModel = {
            setValue: setValueSpy,
            getValue: getValueSpy,
            dispose: sinon.stub(),
            isDisposed: sinon.stub().returns(false)
        } as unknown as ITextModel;

        // Create a stub for modelService.getModel
        modelService = {} as IModelService;
        modelService.getModel = sinon.stub().callsFake((uri: URI) => {
            return uri.toString() === virtualTerminalDocumentUri.toString() ? mockTextModel : null;
        });

        // Create stub services for instantiation service
        textModelService = {} as ITextModelService;
        textModelService.registerTextModelContentProvider = sinon.stub().returns({ dispose: sinon.stub() });

        const markerService = {} as IMarkerService;
        markerService.installResourceFilter = sinon.stub().returns({ dispose: sinon.stub() });

        const languageService = {} as ILanguageService;

        // Set up the services in the instantiation service
        instantiationService.stub(IModelService, modelService);
        instantiationService.stub(ITextModelService, textModelService);
        instantiationService.stub(IMarkerService, markerService);
        instantiationService.stub(ILanguageService, languageService);

        // Create the provider instance
        lspTerminalModelContentProvider = store.add(
            instantiationService.createInstance(
                LspTerminalModelContentProvider,
                capabilityStore,
                1,
                virtualTerminalDocumentUri,
                GeneralShellType.Python
            )
        );
    });

    teardown(() => {
        sinon.restore();
        lspTerminalModelContentProvider?.dispose();
    });

    suite('setContent', () => {
        test('should add delimiter when setting content on empty document', () => {
            getValueSpy.returns('');

            lspTerminalModelContentProvider.setContent('print("hello")');

            assert.strictEqual(setValueSpy.calledOnce, true);
            assert.strictEqual(setValueSpy.args[0][0], VSCODE_LSP_TERMINAL_PROMPT_TRACKER);
        });

        test('should update content with delimiter when document already has content', () => {
            const existingContent = 'previous content\n' + VSCODE_LSP_TERMINAL_PROMPT_TRACKER;
            getValueSpy.returns(existingContent);

            lspTerminalModelContentProvider.setContent('print("hello")');

            assert.strictEqual(setValueSpy.calledOnce, true);
            const expectedContent = 'previous content\n\nprint("hello")\n' + VSCODE_LSP_TERMINAL_PROMPT_TRACKER;
            assert.strictEqual(setValueSpy.args[0][0], expectedContent);
        });

        test('should sanitize content when delimiter is in the middle of existing content', () => {
            // Simulating a corrupted state where the delimiter is in the middle
            const existingContent = 'previous content\n' + VSCODE_LSP_TERMINAL_PROMPT_TRACKER + 'some extra text';
            getValueSpy.returns(existingContent);

            lspTerminalModelContentProvider.setContent('print("hello")');

            assert.strictEqual(setValueSpy.calledOnce, true);
            const expectedContent = 'previous content\n\nprint("hello")\n' + VSCODE_LSP_TERMINAL_PROMPT_TRACKER;
            assert.strictEqual(setValueSpy.args[0][0], expectedContent);
        });

        test('Mac, Linux - createTerminalLanguageVirtualUri should return the correct URI', () => {
            const expectedUri = URI.from({ scheme: Schemas.vscodeTerminal, path: '/terminal1.py' });
            const actualUri = createTerminalLanguageVirtualUri(1, 'py');
            assert.strictEqual(actualUri.toString(), expectedUri.toString());
        });
    });
});

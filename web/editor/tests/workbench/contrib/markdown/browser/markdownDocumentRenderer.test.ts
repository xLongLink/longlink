/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'assert';

import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { createCodeEditorServices } from '@vswork/editor/tests/browser/testCodeEditor.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { renderMarkdownDocument } from '../../../../../../src/vs/workbench/contrib/markdown/browser/markdownDocumentRenderer.js';
import { IExtensionService } from '../../../../../../src/vs/workbench/services/extensions/common/extensions.js';

suite('Markdown Document Renderer Test', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    let instantiationService: TestInstantiationService;
    let extensionService: IExtensionService;
    let languageService: ILanguageService;

    setup(() => {
        instantiationService = createCodeEditorServices(store);
        extensionService = instantiationService.get(IExtensionService);
        languageService = instantiationService.get(ILanguageService);
    });

    test('Should remove images with relative paths by default', async () => {
        const result = await renderMarkdownDocument('![alt](src/img.png)', extensionService, languageService, {});
        assert.strictEqual(result.toString(), `<p><img alt="alt"></p>\n`);
    });

    test('Can enable images with relative paths using setting', async () => {
        const result = await renderMarkdownDocument('![alt](src/img.png)', extensionService, languageService, {
            sanitizerConfig: { allowRelativeMediaPaths: true }
        });

        assert.strictEqual(result.toString(), `<p><img src="src/img.png" alt="alt"></p>\n`);
    });
});

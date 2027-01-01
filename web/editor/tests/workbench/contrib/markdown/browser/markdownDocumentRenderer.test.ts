/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'assert';

import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/editor/tests/core/common/utils.js';
import { ILanguageService } from '@/vs/editor/common/languages/language.js';
import { createCodeEditorServices } from '@web/editor/tests/editor/browser/testCodeEditor.js';
import { TestInstantiationService } from '@web/editor/tests/platform/instantiation/common/instantiationServiceMock.js';

import { renderMarkdownDocument } from '@/vs/workbench/contrib/markdown/browser/markdownDocumentRenderer.js';
import { IExtensionService } from '@/vs/workbench/services/extensions/common/extensions.js';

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

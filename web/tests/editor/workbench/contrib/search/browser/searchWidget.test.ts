/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/tests/editor/core/common/utils.js';
import { IClipboardService } from '@/vs/platform/clipboard/common/clipboardService.js';
import { TestClipboardService } from '@web/tests/editor/platform/clipboard/common/testClipboardService.js';
import { TestConfigurationService } from '@web/tests/editor/platform/configuration/common/testConfigurationService.js';
import { defaultInputBoxStyles, defaultToggleStyles } from '@/vs/platform/theme/browser/defaultStyles.js';

import { SearchWidget } from '@/ui/features/search/searchWidget.js';
import { workbenchInstantiationService } from '@web/tests/editor/workbench/browser/workbenchTestServices.js';

suite('SearchWidget', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();
    let fixture: HTMLElement;

    setup(() => {
        fixture = document.createElement('div');
        document.body.appendChild(fixture);
    });

    teardown(() => fixture.remove());

    test('disposes the context lines toggle', () => {
        const instantiationService = workbenchInstantiationService(
            {
                configurationService: () =>
                    new TestConfigurationService({ search: { searchEditor: { defaultNumberOfContextLines: 1 } } })
            },
            disposables
        );
        instantiationService.stub(IClipboardService, new TestClipboardService());
        const widget = disposables.add(
            instantiationService.createInstance(SearchWidget, fixture, {
                showContextToggle: true,
                inputBoxStyles: defaultInputBoxStyles,
                toggleStyles: defaultToggleStyles
            })
        );
        const toggle = fixture.querySelector<HTMLElement>('.codicon-search-show-context');
        assert.ok(toggle);

        widget.dispose();
        toggle.click();

        assert.strictEqual(toggle.getAttribute('aria-checked'), 'false');
    });
});

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { TestClipboardService } from '@vswork/platform/tests/clipboard/common/testClipboardService.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { defaultInputBoxStyles, defaultToggleStyles } from '@vswork/platform/theme/browser/defaultStyles.js';

import { SearchWidget } from '../../../../../../src/vs/workbench/contrib/search/browser/searchWidget.js';
import { workbenchInstantiationService } from '../../../browser/workbenchTestServices.js';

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

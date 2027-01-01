/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '@vswork/core/browser/dom.js';
import { Button } from '@vswork/ui/base/button/button.js';
import { Event } from '@vswork/core/common/event.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ActionWidgetService, IActionWidgetService } from '@vswork/platform/actionWidget/browser/actionWidget.js';
import {
    IMultiSelectDropdownSection,
    MultiSelectDropdown
} from '@vswork/platform/actionWidget/browser/multiSelectDropdown.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IContextViewService } from '@vswork/platform/contextview/browser/contextView.js';
import { ContextViewService } from '@vswork/platform/contextview/browser/contextViewService.js';
import { ILayoutService } from '@vswork/platform/layout/browser/layoutService.js';
import { registerActionWidgetTestKeybindings } from '@vswork/platform/tests/actionWidget/browser/actionWidgetTestUtils.js';
import { defaultButtonStyles } from '@vswork/platform/theme/browser/defaultStyles.js';

import {
    ComponentFixtureContext,
    createEditorServices,
    defineComponentFixture,
    defineThemedFixtureGroup,
    waitForFixtureCondition
} from '@web/editor/tests/workbench/browser/componentFixtures/fixtureUtils.js';

const sections: readonly IMultiSelectDropdownSection[] = [
    {
        label: 'Weekdays',
        items: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((label) => ({
            id: label,
            label
        }))
    }
];

async function render(context: ComponentFixtureContext): Promise<void> {
    const { container, disposableStore, theme } = context;
    container.style.width = '320px';
    container.style.height = '300px';
    const instantiationService = createEditorServices(disposableStore, {
        colorTheme: theme,
        additionalServices: (registration) => {
            registration.defineInstance(
                ILayoutService,
                new (class extends mock<ILayoutService>() {
                    override readonly mainContainer = container;
                    override readonly activeContainer = container;
                    override readonly onDidLayoutContainer = Event.None;
                    override getContainer(): HTMLElement {
                        return container;
                    }
                })()
            );
            registration.define(IContextViewService, ContextViewService);
            registration.define(IActionWidgetService, ActionWidgetService);
        }
    });
    disposableStore.add(
        registerActionWidgetTestKeybindings(
            container,
            instantiationService.get(IContextKeyService),
            instantiationService
        )
    );
    const button = disposableStore.add(new Button(container, { ...defaultButtonStyles, secondary: true }));
    button.element.style.width = '280px';
    button.element.setAttribute('aria-haspopup', 'menu');
    button.element.setAttribute('aria-expanded', 'false');
    button.label = 'Weekdays';
    const dropdown = disposableStore.add(instantiationService.createInstance(MultiSelectDropdown));
    let selectedIds: readonly string[] = ['Monday', 'Wednesday', 'Friday'];
    disposableStore.add(
        dropdown.onDidChangeSelection((ids) => {
            selectedIds = ids;
        })
    );
    disposableStore.add(
        button.onDidClick(() => dropdown.show({ anchor: button.element, ariaLabel: 'Weekdays', sections, selectedIds }))
    );
    button.element.click();
    context.focus(container.querySelector<HTMLElement>('.monaco-list')!);
    await waitForFixtureCondition(
        () =>
            [...container.querySelectorAll('.scrollbar')].every(
                (element) =>
                    element.classList.contains('invisible') &&
                    dom.getWindow(element).getComputedStyle(element).opacity === '0'
            ),
        'Dropdown scrollbars must be idle before capture'
    );
}

export default defineThemedFixtureGroup(
    { path: 'editor/multiSelectDropdown' },
    {
        Weekdays: defineComponentFixture({
            additionalThemes: ['darkHighContrast', 'lightHighContrast'],
            virtualTime: { enabled: false },
            deferPaint: true,
            render
        })
    }
);

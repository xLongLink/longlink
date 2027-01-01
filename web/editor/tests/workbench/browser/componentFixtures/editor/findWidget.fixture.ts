/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IContextViewProvider } from '@/ui/base/contextview/contextview.js';
import { URI } from '@/vs/base/common/uri.js';
import {
    CodeEditorWidget,
    ICodeEditorWidgetOptions
} from '@/vs/editor/browser/widget/codeEditor/codeEditorWidget.js';
import { FindReplaceState } from '@/vs/editor/contrib/find/browser/findState.js';
import { FindWidget, IFindController } from '@/vs/editor/contrib/find/browser/findWidget.js';
import { IAccessibilityService } from '@/vs/platform/accessibility/common/accessibility.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@/vs/platform/contextkey/common/contextkey.js';
import { IHoverService } from '@/vs/platform/hover/browser/hover.js';
import { IKeybindingService } from '@/vs/platform/keybinding/common/keybinding.js';

import {
    ComponentFixtureContext,
    createEditorServices,
    createTextModel,
    defineComponentFixture,
    defineThemedFixtureGroup
} from '@web/editor/tests/workbench/browser/componentFixtures/fixtureUtils.js';

import '@/vs/editor/contrib/find/browser/findWidget.css';
import '@/ui/base/codicons/codiconStyles.js';

const SAMPLE_CODE = `import { useState } from 'react';

function Counter({ initialCount }: { initialCount: number }) {
	const [count, setCount] = useState(initialCount);

	return (
		<div>
			<p>Count: {count}</p>
			<button onClick={() => setCount(count + 1)}>Increment</button>
			<button onClick={() => setCount(count - 1)}>Decrement</button>
		</div>
	);
}

export default Counter;
`;

interface FindFixtureOptions extends ComponentFixtureContext {
    searchString?: string;
    replaceString?: string;
    showReplace?: boolean;
    matchesCount?: number;
    matchesPosition?: number;
}

async function renderFindWidget(options: FindFixtureOptions): Promise<void> {
    const { container, disposableStore, theme } = options;
    container.style.width = '600px';
    container.style.height = '350px';
    container.style.border = '1px solid var(--vscode-editorWidget-border)';

    const instantiationService = createEditorServices(disposableStore, { colorTheme: theme });

    const textModel = disposableStore.add(
        createTextModel(instantiationService, SAMPLE_CODE, URI.parse('inmemory://find-fixture.tsx'), 'typescript')
    );

    const editorWidgetOptions: ICodeEditorWidgetOptions = { contributions: [] };

    const editor = disposableStore.add(
        instantiationService.createInstance(
            CodeEditorWidget,
            container,
            {
                automaticLayout: true,
                minimap: { enabled: false },
                lineNumbers: 'on',
                scrollBeyondLastLine: false,
                fontSize: 14,
                cursorBlinking: 'solid',
                find: { addExtraSpaceOnTop: false }
            },
            editorWidgetOptions
        )
    );

    editor.setModel(textModel);
    options.focus(editor);

    const state = disposableStore.add(new FindReplaceState());

    const mockController: IFindController = {
        replace: () => {},
        replaceAll: () => {},
        getGlobalBufferTerm: () => Promise.resolve('')
    };

    const mockContextViewProvider: IContextViewProvider = {
        showContextView: () => {},
        hideContextView: () => {},
        layout: () => {}
    };

    disposableStore.add(
        new FindWidget(
            editor,
            mockController,
            state,
            mockContextViewProvider,
            instantiationService.get(IKeybindingService),
            instantiationService.get(IContextKeyService),
            instantiationService.get(IHoverService),
            undefined,
            undefined,
            instantiationService.get(IConfigurationService),
            instantiationService.get(IAccessibilityService)
        )
    );

    state.change(
        {
            searchString: options.searchString ?? 'count',
            isRevealed: true,
            isReplaceRevealed: options.showReplace ?? false,
            replaceString: options.replaceString ?? ''
        },
        false
    );

    // Wait for the CSS transition (top: -64px → 0, 200ms linear)
    await new Promise((resolve) => {
        setTimeout(resolve, 300);
    });
}

export default defineThemedFixtureGroup(
    { path: 'editor/' },
    {
        Find: defineComponentFixture({
            labels: { kind: 'animated' },
            render: (context) => renderFindWidget({ ...context, searchString: 'count' })
        }),
        FindAndReplace: defineComponentFixture({
            labels: { kind: 'animated' },
            render: (context) =>
                renderFindWidget({ ...context, searchString: 'count', replaceString: 'value', showReplace: true })
        })
    }
);

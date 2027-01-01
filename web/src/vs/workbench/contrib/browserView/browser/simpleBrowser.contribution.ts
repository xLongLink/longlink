/* SPDX-License-Identifier: MIT */

import { BrowserInput, BrowserPane, focusSetting, title } from '@/ui/features/browserView/simpleBrowser.js';
import { Disposable } from '@/vs/base/common/lifecycle.js';
import { URI } from '@/vs/base/common/uri.js';
import { ExternalUriOpenerPriority } from '@/vs/editor/common/languages.js';
import { localize, localize2 } from '@/vs/nls.js';
import { Action2, registerAction2 } from '@/vs/platform/actions/common/actions.js';
import { CommandsRegistry } from '@/vs/platform/commands/common/commands.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { Extensions, IConfigurationRegistry } from '@/vs/platform/configuration/common/configurationRegistry.js';
import { SyncDescriptor } from '@/vs/platform/instantiation/common/descriptors.js';
import { IInstantiationService, ServicesAccessor } from '@/vs/platform/instantiation/common/instantiation.js';
import { IQuickInputService } from '@/vs/platform/quickinput/common/quickInput.js';
import { Registry } from '@/vs/platform/registry/common/platform.js';
import { EditorPaneDescriptor, IEditorPaneRegistry } from '@/vs/workbench/browser/editor.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { EditorExtensions, IEditorFactoryRegistry } from '@/vs/workbench/common/editor.js';
import { browserUrl, invalidUrl, isLocalBrowserUrl } from '@/vs/workbench/contrib/browserView/common/simpleBrowser.js';
import { IExternalUriOpenerService } from '@/vs/workbench/contrib/externalUriOpener/common/externalUriOpenerService.js';
import { columnToEditorGroup } from '@/vs/workbench/services/editor/common/editorGroupColumn.js';
import { IEditorGroupsService } from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService, SIDE_GROUP } from '@/vs/workbench/services/editor/common/editorService.js';

class BrowserSerializer {
    canSerialize() {
        return true;
    }
    serialize(input: BrowserInput) {
        return input.history.current;
    }
    deserialize(_service: IInstantiationService, value: string) {
        const url = browserUrl(value);
        return url && new BrowserInput(url);
    }
}

async function show(editors: IEditorService, url: URL, group?: number, preserveFocus = false) {
    const input = editors.editors.find((input) => input instanceof BrowserInput) ?? new BrowserInput(url);
    const visible = editors.visibleEditorPanes.find((pane) => pane.input === input);
    input.history.visit(url);
    const pane = await editors.openEditor(input, { pinned: true, revealIfOpened: true, preserveFocus }, group);
    if (pane === visible && pane instanceof BrowserPane) pane.navigate();
    return !!pane;
}

Registry.as<IEditorPaneRegistry>(EditorExtensions.EditorPane).registerEditorPane(
    EditorPaneDescriptor.create(BrowserPane, BrowserPane.ID, title),
    [new SyncDescriptor(BrowserInput)]
);
Registry.as<IEditorFactoryRegistry>(EditorExtensions.EditorFactory).registerEditorSerializer(
    BrowserInput.ID,
    BrowserSerializer
);
Registry.as<IConfigurationRegistry>(Extensions.Configuration).registerConfiguration({
    id: 'simpleBrowser',
    title,
    properties: {
        [focusSetting]: {
            type: 'boolean',
            default: true,
            description: localize('indicator', 'Show an indicator when the page has keyboard focus.')
        }
    }
});

registerAction2(
    class extends Action2 {
        constructor() {
            super({ id: 'simpleBrowser.show', title: localize2('show', 'Simple Browser: Show'), f1: true });
        }
        async run(accessor: ServicesAccessor, value?: string) {
            const editors = accessor.get(IEditorService);
            const raw =
                value ||
                (await accessor
                    .get(IQuickInputService)
                    .input({
                        prompt: localize('url', 'Enter URL to visit'),
                        placeHolder: 'https://example.com',
                        validateInput: async (value) => (browserUrl(value) ? undefined : invalidUrl)
                    }));
            if (!raw) return;
            const url = browserUrl(raw);
            if (!url) throw new Error(invalidUrl);
            await show(editors, url);
        }
    }
);
CommandsRegistry.registerCommand(
    'simpleBrowser.api.open',
    (accessor, uri: URI, options?: { viewColumn?: number; preserveFocus?: boolean }) => {
        const url = browserUrl(URI.isUri(uri) ? uri.toString(true) : uri);
        if (!url) throw new Error(invalidUrl);
        const column = options?.viewColumn;
        const group = columnToEditorGroup(
            accessor.get(IEditorGroupsService),
            accessor.get(IConfigurationService),
            column && column > 0 ? column - 1 : column
        );
        return show(accessor.get(IEditorService), url, group, options?.preserveFocus);
    }
);

class BrowserOpener extends Disposable {
    constructor(
        @IExternalUriOpenerService openers: IExternalUriOpenerService,
        @IEditorService editors: IEditorService
    ) {
        super();
        this._register(
            openers.registerExternalOpenerProvider({
                async *getOpeners(target) {
                    if (!isLocalBrowserUrl(target.toString(true))) return;
                    yield {
                        id: 'simpleBrowser.open',
                        label: localize('open', 'Open in Simple Browser'),
                        canOpen: async () => ExternalUriOpenerPriority.Default,
                        openExternalUri: async (href) => {
                            const url = browserUrl(href);
                            return (
                                !!url && show(editors, url, editors.activeTextEditorControl ? SIDE_GROUP : undefined)
                            );
                        }
                    };
                }
            })
        );
    }
}

registerWorkbenchContribution2('workbench.contrib.simpleBrowser', BrowserOpener, WorkbenchPhase.BlockRestore);

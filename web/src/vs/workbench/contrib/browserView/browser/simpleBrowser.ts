/* SPDX-License-Identifier: MIT */

import { $, append } from '@vswork/core/browser/dom.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { ExternalUriOpenerPriority } from '@vswork/editor/common/languages.js';
import { Action2, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { Extensions, IConfigurationRegistry } from '@vswork/platform/configuration/common/configurationRegistry.js';
import { IEditorOptions } from '@vswork/platform/editor/common/editor.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { IInstantiationService, ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import { BrowserToolbar } from '@vswork/ui/index.js';

import { EditorPaneDescriptor, IEditorPaneRegistry } from '@/vs/workbench/browser/editor.js';
import { EditorPane } from '@/vs/workbench/browser/parts/editor/editorPane.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import {
    EditorExtensions,
    EditorInputCapabilities,
    IEditorFactoryRegistry,
    IEditorOpenContext
} from '@/vs/workbench/common/editor.js';
import { EditorInput } from '@/vs/workbench/common/editor/editorInput.js';
import { columnToEditorGroup } from '@/vs/workbench/services/editor/common/editorGroupColumn.js';
import { IEditorGroup, IEditorGroupsService } from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService, SIDE_GROUP } from '@/vs/workbench/services/editor/common/editorService.js';
import { IExternalUriOpenerService } from '@/vs/workbench/contrib/externalUriOpener/common/externalUriOpenerService.js';
import { BrowserHistory, browserUrl, invalidUrl, isLocalBrowserUrl } from '@/vs/workbench/contrib/browserView/common/simpleBrowser.js';
import '@/vs/workbench/contrib/browserView/browser/media/simpleBrowser.css';

const title = localize('browser', 'Simple Browser');
const focusSetting = 'simpleBrowser.focusLockIndicator.enabled';

class BrowserInput extends EditorInput {
    static readonly ID = 'workbench.input.simpleBrowser';
    override get typeId() {
        return BrowserInput.ID;
    }
    override get editorId() {
        return 'mainThreadWebview-simpleBrowser.view';
    }
    override get resource() {
        return undefined;
    }
    override get capabilities() {
        return EditorInputCapabilities.Singleton | EditorInputCapabilities.Readonly;
    }
    override getName() {
        return title;
    }
    readonly history: BrowserHistory;

    constructor(url: URL) {
        super();
        this.history = new BrowserHistory(url);
    }
}

class BrowserPane extends EditorPane {
    static readonly ID = 'workbench.editor.simpleBrowser';
    private frame!: HTMLIFrameElement;
    private toolbar!: BrowserToolbar;

    constructor(
        group: IEditorGroup,
        @ITelemetryService telemetry: ITelemetryService,
        @IThemeService theme: IThemeService,
        @IStorageService storage: IStorageService,
        @IOpenerService private readonly opener: IOpenerService,
        @IConfigurationService private readonly configuration: IConfigurationService
    ) {
        super(BrowserPane.ID, group, telemetry, theme, storage);
    }

    protected override createEditor(parent: HTMLElement) {
        const root = append(parent, $('.simple-browser'));
        this.toolbar = append(root, new BrowserToolbar());
        this.toolbar.navigate = target => this.navigate(target);
        this.toolbar.openExternal = url => void this.opener.open(url.href, { openExternal: true, allowContributedOpeners: false });
        this.frame = append(
            root,
            $('iframe', { title, sandbox: 'allow-scripts allow-forms', referrerpolicy: 'no-referrer' })
        );
        const indicator = append(root, $('.focus-indicator'));
        indicator.textContent = localize('locked', 'Focus Locked');
        const update = () => (indicator.hidden = !this.configuration.getValue<boolean>(focusSetting));
        update();
        this._register(this.configuration.onDidChangeConfiguration(update));
    }

    navigate(target?: URL | -1 | 1) {
        if (!(this.input instanceof BrowserInput)) return;
        const history = this.input.history;
        if (typeof target === 'number') history.move(target);
        else if (target) history.visit(target);
        this.toolbar.history = history;
        this.frame.src = history.current;
    }

    override async setInput(
        input: BrowserInput,
        options: IEditorOptions | undefined,
        context: IEditorOpenContext,
        token: CancellationToken
    ) {
        await super.setInput(input, options, context, token);
        if (!token.isCancellationRequested) this.navigate();
    }
    override clearInput() {
        this.toolbar.history = undefined;
        this.frame.src = 'about:blank';
        super.clearInput();
    }
    override focus() {
        this.toolbar.focus();
    }
    override layout() {}
}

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
                (await accessor.get(IQuickInputService).input({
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

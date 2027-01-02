/* SPDX-License-Identifier: MIT */

import { $, append } from '@/base/browser/dom.js';
import { CancellationToken } from '@/base/common/cancellation.js';
import { localize } from '@/nls.js';
import { IConfigurationService } from '@/platform/configuration/common/configuration.js';
import { IEditorOptions } from '@/platform/editor/common/editor.js';
import { IOpenerService } from '@/platform/opener/common/opener.js';
import { IStorageService } from '@/platform/storage/common/storage.js';
import { ITelemetryService } from '@/platform/telemetry/common/telemetry.js';
import { IThemeService } from '@/platform/theme/common/themeService.js';
import { BrowserToolbar } from '@/ui/index.js';

import { EditorPane } from '@/ui/workbench/parts/editor/editorPane.js';
import { EditorInputCapabilities, IEditorOpenContext } from '@/workbench/common/editor.js';
import { EditorInput } from '@/workbench/common/editor/editorInput.js';
import { IEditorGroup } from '@/workbench/services/editor/common/editorGroupsService.js';
import { BrowserHistory } from '@/workbench/contrib/browserView/common/simpleBrowser.js';
import '@/ui/features/browserView/media/simpleBrowser.css';

export const title = localize('browser', 'Simple Browser');
export const focusSetting = 'simpleBrowser.focusLockIndicator.enabled';

export class BrowserInput extends EditorInput {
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

export class BrowserPane extends EditorPane {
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
        const { current, canGoBack, canGoForward } = history;
        this.toolbar.history = { current, canGoBack, canGoForward };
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

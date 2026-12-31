import { addDisposableListener } from '@vswork/core/browser/dom.js';
import DOMPurify from '@vswork/core/browser/dompurify/dompurify.js';
import type { CancellationToken } from '@vswork/core/common/cancellation.js';
import type { IEditorOptions } from '@vswork/platform/editor/common/editor.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import { EditorPaneDescriptor, type IEditorPaneRegistry } from '@vswork/workbench/browser/editor.js';
import { EditorPane } from '@vswork/workbench/browser/parts/editor/editorPane.js';
import { EditorExtensions, EditorInputCapabilities, type IEditorOpenContext } from '@vswork/workbench/common/editor.js';
import { EditorInput } from '@vswork/workbench/common/editor/editorInput.js';
import type { IEditorGroup } from '@vswork/workbench/services/editor/common/editorGroupsService.js';

import type { Solution, View } from './catalog.js';

export class SolutionInput extends EditorInput {
    constructor(
        readonly solution: Solution,
        readonly view: View
    ) {
        super();
    }
    override get typeId() {
        return 'longlink.solution.input';
    }
    override get resource() {
        return undefined;
    }
    override get capabilities() {
        return EditorInputCapabilities.Readonly | EditorInputCapabilities.Singleton;
    }
    override getName() {
        return this.view.title;
    }
    override getDescription() {
        return this.solution.name;
    }
}

class SolutionEditor extends EditorPane {
    static readonly ID = 'longlink.solution.editor';
    private frame!: HTMLIFrameElement;
    private request?: AbortController;
    private nonce?: string;

    constructor(
        group: IEditorGroup,
        @ITelemetryService telemetry: ITelemetryService,
        @IThemeService theme: IThemeService,
        @IStorageService storage: IStorageService
    ) {
        super(SolutionEditor.ID, group, telemetry, theme, storage);
    }

    protected override createEditor(parent: HTMLElement) {
        this.frame = document.createElement('iframe');
        this.frame.setAttribute('sandbox', '');
        this.frame.referrerPolicy = 'no-referrer';
        this.frame.style.cssText = 'display:block;width:100%;height:100%;border:0;color-scheme:inherit';
        parent.append(this.frame);
        this._register(
            addDisposableListener(window, 'message', async (event: MessageEvent<unknown>) => {
                if (event.source !== this.frame.contentWindow || event.origin !== 'null' || !this.nonce) return;
                const data = event.data;
                if (!data || typeof data !== 'object' || !('nonce' in data) || data.nonce !== this.nonce) return;
                const input = this.input;
                if (!(input instanceof SolutionInput) || !input.solution.submit || !this.request) return;
                const request = this.request;
                const nonce = this.nonce;
                this.nonce = undefined;
                try {
                    await input.solution.submit(data, request.signal);
                } catch {
                    if (request.signal.aborted) return;
                    this.nonce = nonce;
                    this.frame.contentWindow?.postMessage('failed', '*');
                    return;
                }
                try {
                    await this.renderPage(input, request.signal);
                } catch {
                    if (!request.signal.aborted) this.frame.contentWindow?.postMessage('refresh-failed', '*');
                }
            })
        );
    }

    override async setInput(
        input: SolutionInput,
        options: IEditorOptions | undefined,
        context: IEditorOpenContext,
        token: CancellationToken
    ) {
        this.request?.abort();
        this.nonce = undefined;
        const request = (this.request = new AbortController());
        await super.setInput(input, options, context, token);
        if (token.isCancellationRequested || request.signal.aborted) return;
        this.frame.title = input.view.title;
        this.frame.srcdoc = '';
        const cancel = token.onCancellationRequested(() => request.abort());
        try {
            await this.renderPage(input, request.signal);
        } catch (error) {
            if (!request.signal.aborted) throw error;
        } finally {
            cancel.dispose();
        }
    }

    private async renderPage(input: SolutionInput, signal: AbortSignal) {
        const html = await input.solution.page(input.view.page, signal);
        if (signal.aborted || this.input !== input) return;
        const body = DOMPurify.sanitize(html, {
            USE_PROFILES: { html: true },
            FORBID_TAGS: ['style', 'link', 'meta', 'base', 'iframe', 'object', 'embed'],
            FORBID_ATTR: ['href', 'src', 'srcset', 'formaction', 'target', 'ping', 'nonce']
        });
        const nonce = input.solution.submit && body.includes('<form') ? crypto.randomUUID() : undefined;
        this.nonce = nonce;
        this.frame.setAttribute('sandbox', nonce ? 'allow-scripts allow-forms' : '');
        const style = getComputedStyle(this.frame);
        const bridge = nonce
            ? `<script nonce="${nonce}">
            let busy = false;
            addEventListener('submit', event => {
                event.preventDefault();
                if (busy || !event.isTrusted || !navigator.userActivation.isActive) return;
                const form = event.target;
                if (form.getAttribute('method') !== 'post') return;
                const fields = Object.fromEntries(new FormData(form));
                busy = true;
                parent.postMessage({ nonce: '${nonce}', action: form.getAttribute('action'), fields }, '*');
            });
            addEventListener('message', event => {
                if (event.source !== parent) return;
                busy = event.data === 'refresh-failed';
                document.querySelector('[role=alert]').textContent = busy ? 'Saved. Reopen the view to refresh.' : 'Could not submit the form.';
            });
        </script><div role="alert"></div>`
            : '';
        this.frame.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${nonce ? `'nonce-${nonce}'` : "'none'"}; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
            <style>body{margin:0;padding:16px;color:${style.color};font:13px/1.5 system-ui}
            h1{font-size:20px;font-weight:500;margin:0 0 16px}
            table{width:100%;border-collapse:collapse;text-align:left}
            th,td{padding:6px 10px;border-bottom:1px solid color-mix(in srgb,currentColor 20%,transparent)}
            input,button,select,textarea{font:inherit;padding:4px 8px;border:1px solid transparent;border-radius:3px}
            input{background:${style.getPropertyValue('--vscode-input-background')};color:${style.getPropertyValue('--vscode-input-foreground')}}
            button{cursor:pointer;background:${style.getPropertyValue('--vscode-button-background')};color:${style.getPropertyValue('--vscode-button-foreground')}}
            :focus-visible{outline:1px solid ${style.getPropertyValue('--vscode-focusBorder')}}</style>${bridge}${body}`;
    }

    override clearInput() {
        this.request?.abort();
        this.nonce = undefined;
        this.frame.srcdoc = '';
        super.clearInput();
    }
    override dispose() {
        this.request?.abort();
        super.dispose();
    }
    override focus() {
        this.frame.focus();
    }
    override layout() {}
}

Registry.as<IEditorPaneRegistry>(EditorExtensions.EditorPane).registerEditorPane(
    EditorPaneDescriptor.create(SolutionEditor, SolutionEditor.ID, 'Solution'),
    [new SyncDescriptor(SolutionInput)]
);

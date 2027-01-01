/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as errors from '@/vs/base/common/errors.js';
import { IDisposable, IReference, toDisposable } from '@/vs/base/common/lifecycle.js';
import * as paths from '@/vs/base/common/path.js';
import * as platform from '@/vs/base/common/platform.js';
import { equalsIgnoreCase, startsWithIgnoreCase } from '@/vs/base/common/strings.js';
import { URI } from '@/vs/base/common/uri.js';

export const Schemas = {
    /**
     * A schema that is used for models that exist in memory
     * only and that have no correspondence on a server or such.
     */
    inMemory: 'inmemory',

    /**
     * A schema that is used for setting files
     */
    vscode: 'vscode',

    /**
     * A schema that is used for internal private files
     */
    internal: 'private',

    /**
     * A walk-through document.
     */
    walkThrough: 'walkThrough',

    http: 'http',

    https: 'https',

    file: 'file',

    mailto: 'mailto',

    untitled: 'untitled',

    data: 'data',

    command: 'command',

    vscodeRemote: 'vscode-remote',

    vscodeRemoteResource: 'vscode-remote-resource',

    vscodeManagedRemoteResource: 'vscode-managed-remote-resource',

    vscodeUserData: 'vscode-userdata',

    vscodeCustomEditor: 'vscode-custom-editor',
    vscodeWindowCanvas: 'vscode-window-canvas',

    vscodeNotebookCell: 'vscode-notebook-cell',
    vscodeNotebookCellMetadata: 'vscode-notebook-cell-metadata',
    vscodeNotebookCellMetadataDiff: 'vscode-notebook-cell-metadata-diff',
    vscodeNotebookCellOutput: 'vscode-notebook-cell-output',
    vscodeNotebookCellOutputDiff: 'vscode-notebook-cell-output-diff',
    vscodeNotebookMetadata: 'vscode-notebook-metadata',
    vscodeInteractiveInput: 'vscode-interactive-input',

    vscodeSettings: 'vscode-settings',

    /** Scheme used for the settings files of named layouts. */
    vscodeLayoutSettings: 'vscode-layout-settings',

    vscodeWorkspaceTrust: 'vscode-workspace-trust',

    vscodeTerminal: 'vscode-terminal',

    /** Scheme used for the image carousel editor. */
    vscodeImageCarousel: 'vscode-image-carousel',

    /** Scheme used for code blocks in chat. */
    vscodeChatCodeBlock: 'vscode-chat-code-block',

    /** Scheme used for LHS of code compare (aka diff) blocks in chat. */
    vscodeChatCodeCompareBlock: 'vscode-chat-code-compare-block',

    /** Scheme used for the chat input editor. */
    vscodeChatEditor: 'vscode-chat-editor',

    /** Scheme used for the chat input part */
    vscodeChatInput: 'chatSessionInput',

    /** Scheme used for the Agents window new-session composer input */
    sessionsChatInput: 'sessions-chat',

    /** Scheme used for local chat session content */
    vscodeLocalChatSession: 'vscode-chat-session',

    /** Scheme used for read-only resources owned by a chat response or attachment */
    vscodeChatResponseResource: 'vscode-chat-response-resource',
    /** Scheme used for Agent Host terminal channels. */
    agentHostTerminal: 'ahp-terminal',
    /** Scheme used for subscription-backed Agent Host terminal output editors. */
    vscodeChatTerminalOutput: 'vscode-chat-terminal-output',

    /**
     * Scheme used internally for webviews that aren't linked to a resource (i.e. not custom editors)
     */
    webviewPanel: 'webview-panel',

    /**
     * Scheme used for loading the wrapper html and script in webviews.
     */
    vscodeWebview: 'vscode-webview',

    /**
     * Scheme used for integrated browser tabs using WebContentsView.
     */
    vscodeBrowser: 'vscode-browser',

    /**
     * Scheme used for extension pages
     */
    extension: 'extension',

    /**
     * Scheme used as a replacement of `file` scheme to load
     * files with our custom protocol handler (desktop only).
     */
    vscodeFileResource: 'vscode-file',

    /**
     * Scheme used for temporary resources
     */
    tmp: 'tmp',

    /**
     * Scheme used vs live share
     */
    vsls: 'vsls',

    /**
     * Scheme used by the built-in git extension for resources at a specific revision
     */
    git: 'git',

    /**
     * Scheme used for the Source Control commit input's text document
     */
    vscodeSourceControl: 'vscode-scm',

    /**
     * Scheme used for input box for creating comments.
     */
    commentsInput: 'comment',

    /**
     * Scheme used for special rendering of settings in the release notes
     */
    codeSetting: 'code-setting',

    /**
     * Scheme used for output panel resources
     */
    outputChannel: 'output',

    /**
     * Scheme used for the accessible view
     */
    accessibleView: 'accessible-view',

    /**
     * Used for snapshots of chat edits
     */
    chatEditingSnapshotScheme: 'chat-editing-snapshot-text-model',
    chatEditingModel: 'chat-editing-text-model',

    /**
     * Used for rendering multidiffs in copilot agent sessions
     */
    copilotPr: 'copilot-pr'
};

export function matchesScheme(target: URI | string, scheme: string): boolean {
    if (URI.isUri(target)) {
        return equalsIgnoreCase(target.scheme, scheme);
    } else {
        return startsWithIgnoreCase(target, scheme + ':');
    }
}

export function matchesSomeScheme(target: URI | string, ...schemes: string[]): boolean {
    return schemes.some((scheme) => matchesScheme(target, scheme));
}

export const connectionTokenCookieName = 'vscode-tkn';
export const connectionTokenQueryName = 'tkn';

class RemoteAuthoritiesImpl {
    private readonly _hosts = Object.create(null) as { [authority: string]: string | undefined };
    private readonly _ports = Object.create(null) as { [authority: string]: number | undefined };
    private readonly _connectionTokens = Object.create(null) as { [authority: string]: string | undefined };
    private _preferredWebSchema: 'http' | 'https' = 'http';
    private _delegate: ((uri: URI) => URI) | null = null;
    private _serverRootPath: string = '/';

    setPreferredWebSchema(schema: 'http' | 'https') {
        this._preferredWebSchema = schema;
    }

    setDelegate(delegate: (uri: URI) => URI): void {
        this._delegate = delegate;
    }

    setServerRootPath(product: { quality?: string; commit?: string }, serverBasePath: string | undefined): void {
        this._serverRootPath = paths.posix.join(serverBasePath ?? '/', getServerProductSegment(product));
    }

    getServerRootPath(): string {
        return this._serverRootPath;
    }

    private get _remoteResourcesPath(): string {
        return paths.posix.join(this._serverRootPath, Schemas.vscodeRemoteResource);
    }

    set(authority: string, host: string, port: number): void {
        this._hosts[authority] = host;
        this._ports[authority] = port;
    }

    setConnectionToken(authority: string, connectionToken: string): void {
        this._connectionTokens[authority] = connectionToken;
    }

    getPreferredWebSchema(): 'http' | 'https' {
        return this._preferredWebSchema;
    }

    rewrite(uri: URI): URI {
        if (this._delegate) {
            try {
                return this._delegate(uri);
            } catch (err) {
                errors.onUnexpectedExternalError(err);
                return uri;
            }
        }
        const authority = uri.authority;
        let host = this._hosts[authority];
        if (host && host.indexOf(':') !== -1 && host.indexOf('[') === -1) {
            host = `[${host}]`;
        }
        const port = this._ports[authority];
        const connectionToken = this._connectionTokens[authority];
        let query = `path=${encodeURIComponent(uri.path)}`;
        if (typeof connectionToken === 'string') {
            query += `&${connectionTokenQueryName}=${encodeURIComponent(connectionToken)}`;
        }
        return URI.from({
            scheme: platform.isWeb ? this._preferredWebSchema : Schemas.vscodeRemoteResource,
            authority: `${host}:${port}`,
            path: this._remoteResourcesPath,
            query
        });
    }
}

export const RemoteAuthorities = new RemoteAuthoritiesImpl();

export function getServerProductSegment(product: { quality?: string; commit?: string }) {
    return `${product.quality ?? 'oss'}-${product.commit ?? 'dev'}`;
}

/**
 * A string pointing to a path inside the app. It should not begin with ./ or ../
 */
export type AppResourcePath =
    | `a${string}`
    | `b${string}`
    | `c${string}`
    | `d${string}`
    | `e${string}`
    | `f${string}`
    | `g${string}`
    | `h${string}`
    | `i${string}`
    | `j${string}`
    | `k${string}`
    | `l${string}`
    | `m${string}`
    | `n${string}`
    | `o${string}`
    | `p${string}`
    | `q${string}`
    | `r${string}`
    | `s${string}`
    | `t${string}`
    | `u${string}`
    | `v${string}`
    | `w${string}`
    | `x${string}`
    | `y${string}`
    | `z${string}`;

export const builtinExtensionsPath: AppResourcePath = 'vs/../../extensions';
export const nodeModulesPath: AppResourcePath = 'vs/../../node_modules';
export const nodeModulesAsarPath: AppResourcePath = 'vs/../../node_modules.asar';
export const nodeModulesAsarUnpackedPath: AppResourcePath = 'vs/../../node_modules.asar.unpacked';

export const AGENTS_AUTHORITY = 'agents';
export const VSCODE_AUTHORITY = 'vscode-app';

interface BrowserUriProvider {
    uriToBrowserUri?: (uri: URI) => URI;
    resolve: (uri: URI) => Promise<IReference<URI>>;
}

class FileAccessImpl {
    private static readonly FALLBACK_AUTHORITY = VSCODE_AUTHORITY;
    private readonly browserUriProviders = new Map<string, BrowserUriProvider>();

    /** The application directory containing `.build/out` in development or `out` in packaged builds. */
    get appRoot(): URI {
        const output = this.asFileUri('');
        return URI.joinPath(output, /\/\.build\/out(?:-build)?\/?$/.test(output.path) ? '../..' : '..');
    }

    /** Registers a browser-resource transport for a filesystem scheme. */
    registerBrowserUriProvider(scheme: string, provider: BrowserUriProvider): IDisposable {
        if (this.browserUriProviders.has(scheme)) {
            throw new Error(`Browser URI provider already registered for ${scheme}`);
        }
        this.browserUriProviders.set(scheme, provider);
        return toDisposable(() => this.browserUriProviders.delete(scheme));
    }

    /** Resolves filesystem resources, including scoped object URLs on web hosts without a resource endpoint. */
    resolveBrowserUri(uri: URI): Promise<IReference<URI>> | undefined {
        return this.browserUriProviders.get(uri.scheme)?.resolve(uri);
    }

    /**
     * Returns a URI to use in contexts where the browser is responsible
     * for loading (e.g. fetch()) or when used within the DOM.
     *
     * **Note:** use `dom.ts#asCSSUrl` whenever the URL is to be used in CSS context.
     */
    asBrowserUri(resourcePath: AppResourcePath | ''): URI {
        const uri = this.toUri(resourcePath);
        return this.uriToBrowserUri(uri);
    }

    /**
     * Returns a URI to use in contexts where the browser is responsible
     * for loading (e.g. fetch()) or when used within the DOM.
     *
     * **Note:** use `dom.ts#asCSSUrl` whenever the URL is to be used in CSS context.
     */
    uriToBrowserUri(uri: URI): URI {
        const provider = this.browserUriProviders.get(uri.scheme);
        if (provider?.uriToBrowserUri) {
            return provider.uriToBrowserUri(uri);
        }
        // Handle remote URIs via `RemoteAuthorities`
        if (uri.scheme === Schemas.vscodeRemote) {
            return RemoteAuthorities.rewrite(uri);
        }

        // Convert to `vscode-file` resource..
        if (
            // ...only ever for `file` resources
            uri.scheme === Schemas.file &&
            // ...and we run in native environments
            (platform.isNative ||
                // ...or web worker extensions on desktop
                platform.webWorkerOrigin === `${Schemas.vscodeFileResource}://${FileAccessImpl.FALLBACK_AUTHORITY}`)
        ) {
            return uri.with({
                scheme: Schemas.vscodeFileResource,
                // We need to provide an authority here so that it can serve
                // as origin for network and loading matters in chromium.
                // If the URI is not coming with an authority already, we
                // add our own
                authority: uri.authority || FileAccessImpl.FALLBACK_AUTHORITY,
                query: null,
                fragment: null
            });
        }

        return uri;
    }

    /**
     * Returns the `file` URI to use in contexts where node.js
     * is responsible for loading.
     */
    asFileUri(resourcePath: AppResourcePath | ''): URI {
        const uri = this.toUri(resourcePath);
        return this.uriToFileUri(uri);
    }

    /**
     * Returns the `file` URI to use in contexts where node.js
     * is responsible for loading.
     */
    uriToFileUri(uri: URI): URI {
        // Only convert the URI if it is `vscode-file:` scheme
        if (uri.scheme === Schemas.vscodeFileResource) {
            return uri.with({
                scheme: Schemas.file,
                // Only preserve the `authority` if it is different from
                // our fallback authority. This ensures we properly preserve
                // Windows UNC paths that come with their own authority.
                authority: uri.authority !== FileAccessImpl.FALLBACK_AUTHORITY ? uri.authority : null,
                query: null,
                fragment: null
            });
        }

        return uri;
    }

    private toUri(uriOrModule: URI | string): URI {
        if (URI.isUri(uriOrModule)) {
            return uriOrModule;
        }

        if (globalThis._VSCODE_FILE_ROOT) {
            const rootUriOrPath = globalThis._VSCODE_FILE_ROOT;
            if (uriOrModule.startsWith('vs/../../')) {
                return URI.joinPath(this.appRoot, uriOrModule.slice('vs/../../'.length));
            }

            // File URL (with scheme)
            if (/^\w[\w\d+.-]*:\/\//.test(rootUriOrPath)) {
                return URI.joinPath(URI.parse(rootUriOrPath, true), uriOrModule);
            }

            // File Path (no scheme)
            const modulePath = paths.join(rootUriOrPath, uriOrModule);
            return URI.file(modulePath);
        }

        throw new Error('Cannot determine URI for module id!');
    }
}

export const FileAccess = new FileAccessImpl();

export const CacheControlheaders: Record<string, string> = Object.freeze({ 'Cache-Control': 'no-cache, no-store' });

export const DocumentPolicyheaders: Record<string, string> = Object.freeze({
    'Document-Policy': 'include-js-call-stacks-in-crash-reports'
});

export const COI = (() => {
    const coiHeaders = new Map<string, Record<string, string>>([
        ['1', { 'Cross-Origin-Opener-Policy': 'same-origin' }],
        ['2', { 'Cross-Origin-Embedder-Policy': 'require-corp' }],
        ['3', { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }]
    ]);

    const CoopAndCoep = Object.freeze(coiHeaders.get('3'));

    const coiSearchParamName = 'vscode-coi';

    /**
     * Extract desired headers from `vscode-coi` invocation
     */
    function getHeadersFromQuery(url: string | URI | URL): Record<string, string> | undefined {
        let params: URLSearchParams | undefined;
        if (typeof url === 'string') {
            params = new URL(url).searchParams;
        } else if (url instanceof URL) {
            params = url.searchParams;
        } else if (URI.isUri(url)) {
            params = new URL(url.toString(true)).searchParams;
        }
        const value = params?.get(coiSearchParamName);
        if (!value) {
            return undefined;
        }
        return coiHeaders.get(value);
    }

    /**
     * Add the `vscode-coi` query attribute based on wanting `COOP` and `COEP`. Will be a noop when `crossOriginIsolated`
     * isn't enabled the current context
     */
    function addSearchParam(urlOrSearch: URLSearchParams | Record<string, string>, coop: boolean, coep: boolean): void {
        if (!(globalThis as typeof globalThis & { crossOriginIsolated?: boolean }).crossOriginIsolated) {
            // depends on the current context being COI
            return;
        }
        const value = coop && coep ? '3' : coep ? '2' : '1';
        if (urlOrSearch instanceof URLSearchParams) {
            urlOrSearch.set(coiSearchParamName, value);
        } else {
            urlOrSearch[coiSearchParamName] = value;
        }
    }
    return { CoopAndCoep, getHeadersFromQuery, addSearchParam } as const;
})();

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { decodeBase64, encodeBase64, VSBuffer } from '@vswork/core/common/buffer.js';
import { Disposable, IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { URI } from '@vswork/core/common/uri.js';

/**
 * The URI scheme for accessing files on a remote agent host.
 *
 * The original file path is kept verbatim as the URI path so resource
 * labels, language detection, and path comparisons see a real path. The
 * original scheme, authority, query, and content path (when different) are carried in a single
 * url-safe-base64 `_ah` query parameter so any remote resource can be
 * represented without assuming `file://`:
 *
 * ```
 * vscode-agent-host://[connectionAuthority][originalPath]?_ah=[meta]#[originalFragment]
 * ```
 *
 * where `meta` is {@link IAgentHostUriMeta} as url-safe-base64-encoded
 * JSON. Encoding the metadata as a single opaque parameter (rather than
 * raw JSON) keeps the query a well-formed parameter list, so unrelated
 * query parameters such as `vscodeLinkType` can coexist on the wrapped
 * URI without corrupting the metadata. For example,
 * `file:///home/user/foo.ts` on remote `my-server` becomes:
 * ```
 * vscode-agent-host://my-server/home/user/foo.ts?_ah=eyJzY2hlbWUiOiJmaWxlIn0
 * ```
 */
export const AGENT_HOST_SCHEME = 'vscode-agent-host';

/**
 * Maps resource URIs between the Agent Host and its client.
 */
export interface IAgentHostResourceUriMapper {
    /** Authority used for wrapped client resources, absent for identity mappings. */
    readonly connectionAuthority?: string;
    fromAgentHost(resource: URI): URI;
    toAgentHost(resource: URI): URI;
}

export const identityAgentHostResourceUriMapper: IAgentHostResourceUriMapper = {
    fromAgentHost: (resource) => resource,
    toAgentHost: (resource) => resource
};

/**
 * Query parameter that carries the {@link IAgentHostUriMeta} payload.
 */
const AGENT_HOST_META_PARAM = '_ah';

/**
 * Metadata carried in the query of a {@link AGENT_HOST_SCHEME} URI so the
 * original URI can be reconstructed while keeping the path label-friendly.
 */
interface IAgentHostUriMeta {
    /** Original URI scheme (e.g. `file`, `git-blob`). */
    readonly scheme: string;
    /** Original URI authority, omitted when empty. */
    readonly authority?: string;
    /** Original content URI path when the wrapper displays the file's path instead. */
    readonly path?: string;
    /** Original URI query, omitted when empty. */
    readonly query?: string;
    /**
     * Set when the wrapped URI came from a protocol `ContentRef` rather than
     * from the host's filesystem. Omitted otherwise. See
     * {@link toAgentHostContentUri}.
     */
    readonly contentRef?: true;
    /** Full file identity, so snapshots for same-path files remain distinct. */
    readonly fileUri?: string;
}

/**
 * Wraps a remote URI into a {@link AGENT_HOST_SCHEME} URI that can be
 * resolved through the agent host filesystem provider.
 *
 * @param originalUri The URI on the remote (e.g. `file:///path` or
 *   `agenthost-content:///sessionId/...`)
 * @param connectionAuthority The sanitized connection identifier used as
 *   the URI authority (from {@link agentHostAuthority}).
 */
export function toAgentHostUri(originalUri: URI, connectionAuthority: string): URI {
    return wrapAgentHostUri(originalUri, connectionAuthority, false);
}

/**
 * Wraps a `ContentRef` for `resourceRead`, optionally displaying its file's path
 * while preserving the original content URI. Directly resolvable local filesystem URIs stay unchanged.
 */
export function toAgentHostContentUri(originalUri: URI, connectionAuthority: string, fileUri?: URI): URI {
    return wrapAgentHostUri(originalUri, connectionAuthority, true, fileUri);
}

/**
 * Maps a host-side URI into client space.
 *
 * Content references use {@link toAgentHostContentUri}, with `fileUri` providing
 * the file identity for labels and comparisons when available.
 */
export type AgentHostUriMapper = (uri: URI, options?: { readonly contentRef?: boolean; readonly fileUri?: URI }) => URI;

/** Schemes this window reads directly, so the local agent host's URIs with them stay unwrapped. */
const localWindowSchemes = new Set<string>([Schemas.file, Schemas.vscodeRemote]);

/**
 * Lets this window read the local agent host's URIs with `scheme` directly,
 * for example the scheme of an open virtual workspace whose files a local
 * session reports.
 */
export function registerLocalAgentHostWindowScheme(scheme: string): IDisposable {
    if (localWindowSchemes.has(scheme)) {
        return Disposable.None;
    }
    localWindowSchemes.add(scheme);
    return toDisposable(() => localWindowSchemes.delete(scheme));
}

/** The schemes the local agent host's URIs keep unwrapped, so chat must also allow them as links. */
export function getLocalAgentHostWindowSchemes(): readonly string[] {
    return [...localWindowSchemes];
}

function wrapAgentHostUri(originalUri: URI, connectionAuthority: string, contentRef: boolean, fileUri?: URI): URI {
    if (connectionAuthority === 'local' && localWindowSchemes.has(originalUri.scheme)) {
        return originalUri;
    }

    const displayPath = fileUri?.path ?? originalUri.path;
    const path = displayPath && !displayPath.startsWith('/') ? `/${displayPath}` : displayPath;
    const meta: IAgentHostUriMeta = {
        scheme: originalUri.scheme,
        ...(originalUri.authority ? { authority: originalUri.authority } : {}),
        ...(path !== originalUri.path ? { path: originalUri.path } : {}),
        ...(originalUri.query ? { query: originalUri.query } : {}),
        ...(contentRef ? ({ contentRef: true } as const) : {}),
        ...(fileUri ? { fileUri: fileUri.toString() } : {})
    };
    const params = new URLSearchParams();
    params.set(AGENT_HOST_META_PARAM, encodeBase64(VSBuffer.fromString(JSON.stringify(meta)), false, true));
    return URI.from({
        scheme: AGENT_HOST_SCHEME,
        authority: connectionAuthority,
        path: path || '/',
        query: params.toString(),
        fragment: originalUri.fragment
    });
}

/**
 * Reads the {@link IAgentHostUriMeta} payload off a {@link AGENT_HOST_SCHEME}
 * URI, or `undefined` when it is absent or malformed.
 */
function readAgentHostUriMeta(agentHostUri: URI): Partial<IAgentHostUriMeta> | undefined {
    const encoded = agentHostUri.query ? new URLSearchParams(agentHostUri.query).get(AGENT_HOST_META_PARAM) : null;
    if (!encoded) {
        return undefined;
    }
    try {
        return JSON.parse(decodeBase64(encoded).toString()) as Partial<IAgentHostUriMeta>;
    } catch {
        return undefined;
    }
}

/**
 * Whether the URI wraps a protocol `ContentRef` — content read with
 * `resourceRead`, never resolved with `resourceResolve`.
 *
 * See {@link toAgentHostContentUri}.
 */
export function isAgentHostContentRefUri(agentHostUri: URI): boolean {
    if (agentHostUri.scheme !== AGENT_HOST_SCHEME) {
        return false;
    }
    return readAgentHostUriMeta(agentHostUri)?.contentRef === true;
}

/**
 * Whether the URI represents a host filesystem path under {@link AGENT_HOST_SCHEME}
 * (either bare/normalized without `_ah` metadata, or wrapping a `file:` URI at the
 * same path without a separate authority or `contentRef` marker).
 */
export function isAgentHostFileUri(agentHostUri: URI): boolean {
    if (agentHostUri.scheme !== AGENT_HOST_SCHEME) {
        return false;
    }
    const encoded = agentHostUri.query ? new URLSearchParams(agentHostUri.query).get(AGENT_HOST_META_PARAM) : null;
    if (!encoded) {
        return true;
    }
    const meta = readAgentHostUriMeta(agentHostUri);
    return !!meta && !meta.contentRef && meta.scheme === Schemas.file && !meta.authority && meta.path === undefined;
}

/**
 * Extracts the original URI from a {@link AGENT_HOST_SCHEME} URI.
 *
 * The inverse of {@link toAgentHostUri}.
 */
export function fromAgentHostUri(agentHostUri: URI): URI {
    if (agentHostUri.scheme !== AGENT_HOST_SCHEME) {
        return agentHostUri;
    }

    const meta = readAgentHostUriMeta(agentHostUri);

    if (!meta || typeof meta.scheme !== 'string') {
        // Missing/invalid metadata — fall back to treating the path as a
        // file path so callers get a usable URI instead of an exception.
        return URI.from({ scheme: Schemas.file, path: agentHostUri.path, fragment: agentHostUri.fragment });
    }

    return URI.from({
        scheme: meta.scheme,
        authority: meta.authority || undefined,
        path: typeof meta.path === 'string' ? meta.path : agentHostUri.path,
        query: meta.query || '',
        fragment: agentHostUri.fragment
    });
}

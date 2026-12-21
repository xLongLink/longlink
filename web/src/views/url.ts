export const RELATIVE_URL_ORIGIN = 'http://longlink.local';

/** Resolves external HTTP(S) navigation without embedded credentials. */
export function resolveExternalUrl(baseUrl: string, path: string): string | undefined {
    const value = path.trim();

    if (!(URL.canParse(value) || value.startsWith('//')) || !URL.canParse(value, baseUrl)) return undefined;
    const url = new URL(value, baseUrl);

    if ((url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password) return url.href;
}

/** Returns whether a URL can be safely fetched relative to a solution base URL. */
function isSolutionRelativeUrl(path: string): boolean {
    // Block Windows separators before URL parsing.
    if (path.includes('\\')) return false;

    // Use URL parsing to catch protocol-relative values without hand-rolled host checks.
    try {
        const url = new URL(path, RELATIVE_URL_ORIGIN);

        return url.origin === RELATIVE_URL_ORIGIN;
    } catch {
        return false;
    }
}

/** Resolves a Solution request URL while blocking cross-origin and protocol URLs. */
export function resolveRequestUrl(baseUrl: string, path: string): string {
    const value = path.trim();

    // Reject requests that would leave the solution origin.
    if (!isSolutionRelativeUrl(value)) {
        throw new Error('Solution request URL must be solution-relative');
    }

    // Reject encoded separators and dot segments before browser URL normalization can escape the proxy prefix.
    if (/(?:^|\/)(?=[^/]*%2e)(?:\.|%2e){1,2}(?=\/|$)|%2f|%5c/iu.test(value.split(/[?#]/u, 1)[0])) {
        throw new Error('Solution request URL must remain within the solution');
    }

    // Preserve solution-relative leading slashes while resolving through the platform solution proxy.
    const base = new URL(baseUrl, RELATIVE_URL_ORIGIN);
    const basePathname = base.pathname.endsWith('/') ? base.pathname : `${base.pathname}/`;
    const url = new URL(value.replace(/^\/+/u, ''), `${base.origin}${basePathname}`);

    // Require the normalized browser URL to retain the complete solution proxy path.
    if (!url.pathname.startsWith(basePathname)) {
        throw new Error('Solution request URL must remain within the solution');
    }

    return base.origin === RELATIVE_URL_ORIGIN ? `${url.pathname}${url.search}${url.hash}` : url.toString();
}

/** Resolves a capability URL without proxy-prefix traversal or ambiguous decoding. */
export function requestUrl(base: string, path: string): string {
    if (/%(?:[01][0-9a-f]|7f|25|2e|2f|5c)|[\s\\]|\p{Cc}/iu.test(path.split(/[?#]/u, 1)[0])) {
        throw new Error('Request path must remain within the Solution');
    }

    return resolveRequestUrl(base, path);
}

/** Admits sandbox navigation while preserving the established route canonicalization. */
export function resolveScopedNavigationUrl(baseUrl: string, path: string): string {
    if (!path) return '';

    try {
        requestUrl(baseUrl, path);
        return resolveNavigationUrl(baseUrl, path);
    } catch {
        return '';
    }
}

/** Resolves a solution navigation URL or omits invalid destinations. */
export function resolveNavigationUrl(baseUrl: string, path: string): string {
    const value = path.trim();

    if (!value || !isSolutionRelativeUrl(value)) return '';

    const base = new URL(baseUrl, RELATIVE_URL_ORIGIN);
    const pathUrl = new URL(path, RELATIVE_URL_ORIGIN);
    const resolvedSegments = base.pathname.split('/').filter(Boolean);
    const baseDepth = resolvedSegments.length;
    const pathEnd = path.search(/[?#]/u);
    const pathSegments = (pathEnd === -1 ? path : path.slice(0, pathEnd)).split('/');

    // Apply relative path segments on top of the base path.
    for (const segment of pathSegments) {
        // Ignore empty and current-directory segments.
        if (!segment || segment === '.') continue;

        // Resolve parent-directory segments without escaping the base.
        if (segment === '..') {
            // Only pop segments added by the relative path.
            if (resolvedSegments.length > baseDepth) {
                resolvedSegments.pop();
            }

            continue;
        }

        resolvedSegments.push(segment);
    }

    return `${base.origin === RELATIVE_URL_ORIGIN ? '' : base.origin}/${resolvedSegments.join('/')}${pathUrl.search}${pathUrl.hash}`;
}

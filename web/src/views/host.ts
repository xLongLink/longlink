import type { Options } from 'ky';
import { requestUrl } from '@/views/url';
import { api, ApiError } from '@/lib/api';
import { REQUEST_TIMEOUT } from './pending';
import { previewKind } from '@xlonglink/core/ui/file-viewer';
import { responseSchema, type ViewData, type RequestCommand, type DownloadCommand } from './protocol';

export const STARTUP_FAILURES = {
    assets: 'The View runtime assets could not be loaded or did not match the manifest.',
    preparation: 'The isolated View document could not be prepared.',
    transfer: 'The isolated View could not receive its startup capabilities.',
    readiness: 'The isolated View did not become ready within 10 seconds.'
} as const;

/** Loads a response without redirects within the request lifetime. */
export async function load(
    url: string,
    options: Pick<Options, 'headers' | 'method' | 'body' | 'cache'> & { signal: AbortSignal }
): Promise<Response> {
    // Bound the complete response lifetime, including a server that stalls after sending headers.
    return await api(url, {
        ...options,
        signal: AbortSignal.any([options.signal, AbortSignal.timeout(REQUEST_TIMEOUT)]),
        redirect: 'error',
        timeout: false
    });
}

/** Executes one validated request using only host-owned credentials and fixed options. */
export async function request(base: string, command: RequestCommand, signal: AbortSignal): Promise<ViewData> {
    const url = requestUrl(base, command.path);
    let form: FormData | undefined;

    // Preserve an explicit empty form while populating only supplied entries.
    if (command.form !== undefined) {
        form = new FormData();

        for (const [name, value] of command.form) form.append(name, value);
    }

    // Revalidate binary previews when files change without changing their URLs.
    const binary = command.binary ?? false;
    const response = await load(url, {
        method: command.method,
        body: form,
        cache: binary ? 'no-cache' : undefined,
        signal
    });

    if (binary) {
        const body = await response.blob();
        const media = body.type.split(';', 1)[0].trim().toLowerCase();
        const type = media === 'image/svg+xml' || previewKind(media) !== undefined ? media : 'application/octet-stream';

        return body.slice(0, body.size, type);
    }
    const text = await response.text();

    // Validate the serialized response before sending it over the capability channel.
    return text ? responseSchema.parse(JSON.parse(text)) : null;
}

/** Downloads Solution bytes in the host without granting sandbox navigation or downloads. */
export async function download(base: string, command: DownloadCommand, signal: AbortSignal): Promise<null> {
    // Treat every download as inert attachment bytes, including HTML and SVG documents.
    const response = await load(requestUrl(base, command.path), { signal });
    const body = await response.blob();
    signal.throwIfAborted();
    const url = URL.createObjectURL(new Blob([body], { type: 'application/octet-stream' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = command.filename;

    // Let the browser acquire the URL before releasing it, even if activation fails.
    try {
        document.body.append(link);
        link.click();
    } finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 0);
    }

    return null;
}

/** Exposes bounded client-facing errors without transport URLs, stack traces, or server failures. */
export function requestError(cause: unknown): ApiError {
    // Backend client errors contain actionable validation and permission feedback.
    if (cause instanceof ApiError) {
        return new ApiError(
            cause.status < 500
                ? cause.message.slice(0, 1024)
                : 'The server could not complete the request. Please try again.',
            cause.status
        );
    }

    // Explain supported transport failures without echoing arbitrary network diagnostics.
    if (cause instanceof SyntaxError) return new ApiError('The Solution returned an invalid JSON response.', 0);

    if (cause instanceof Error && cause.name === 'TimeoutError') return new ApiError('Solution request timed out.', 0);

    return new ApiError('Solution request failed. Please try again.', 0);
}

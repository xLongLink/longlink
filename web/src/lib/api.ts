import { z } from 'zod';

export class ApiError extends Error {
    readonly status: number;
    readonly url: string;
    constructor(message: string, status: number, url: string) {
        super(message);
        this.status = status;
        this.url = url;
    }
}

export const apiOrigin = globalThis.document?.documentElement.dataset.apiOrigin ?? '';
const issue = z.object({ msg: z.string(), loc: z.array(z.union([z.string(), z.number()])).catch([]) });

async function failure(response: Response) {
    const data: unknown = await response.json().catch(() => null);
    const detail = z.object({ detail: z.unknown() }).safeParse(data).data?.detail;
    if (typeof detail === 'string' && detail.trim()) return detail;
    if (response.status === 422 && Array.isArray(detail)) {
        const messages = detail.slice(0, 5).flatMap((value) => {
            const parsed = issue.safeParse(value).data;
            if (!parsed) return [];
            return [[parsed.loc.slice(1).join('.'), parsed.msg].filter(Boolean).join(': ')];
        });
        if (messages.length) return messages.join('; ');
    }
    return 'The server could not complete the request. Please try again.';
}

export async function api(path: string, method = 'GET', body?: unknown, signal?: AbortSignal, account?: string) {
    const url = apiOrigin + path;
    const response = await fetch(url, {
        method,
        signal,
        credentials: 'include',
        cache: 'no-store',
        headers: {
            Accept: 'application/json',
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
            ...(account ? { 'X-LongLink-Account': account } : {})
        },
        body: JSON.stringify(body)
    });
    if (!response.ok) throw new ApiError(await failure(response), response.status, url);
    return response;
}

export async function read<T extends z.ZodType>(
    path: string,
    schema: T,
    signal: AbortSignal,
    account?: string
): Promise<z.output<T>> {
    const response = await api(path, 'GET', undefined, signal, account);
    const data: unknown = await response.json();
    return schema.parse(data);
}

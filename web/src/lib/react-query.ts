import { z } from 'zod';
import { api, ApiError } from '@/lib/api';
import type { StandardSchemaV1 } from 'ky';
import { createErrorReporter, isCanceledRequest } from '@/lib/errors';
import { type Query, QueryCache, QueryClient, queryOptions } from '@tanstack/react-query';

const identitySchema = z.object({ id: z.string() });

export const currentUserPath = '/api/v1/me';
export const currentUserKey = ['api', currentUserPath] as const;

/** Defines a cancellable, validated API query keyed by its full request path. */
export function apiQueryOptions<Schema extends StandardSchemaV1>(path: string, schema: Schema) {
    // Keep cache identity and fetch policy identical for hooks and batched queries.
    return queryOptions({
        queryKey: ['api', path] as const,
        queryFn: async ({ signal }) => await api(path, { signal }).json(schema),
        retry: false,
        staleTime: 0
    });
}

/** Creates an isolated query cache for one browser or prerendered document. */
export function createQueryRuntime(
    notify: (message: string) => void,
    platformSession: boolean,
    resetNotifications: () => void
) {
    const notifyError = createErrorReporter(notify);
    const failedQueries = new WeakMap<object, string>();

    /** Apply session policy consistently to cached and direct requests. */
    function reportError(cause: unknown, shouldNotify = true) {
        if (isCanceledRequest(cause)) return;

        if (platformSession && cause instanceof ApiError && cause.status === 401 && cause.url !== '') {
            const url = new URL(cause.url);

            // Reuse the cancellable identity query; a Solution 401 does not prove session loss.
            if (
                typeof window !== 'undefined' &&
                url.origin === window.location.origin &&
                url.pathname.startsWith('/api/v1/')
            ) {
                void refreshIdentity(client, notifyError);
            }
        }

        if (shouldNotify) notifyError(cause);
    }

    async function clearPreviousSession(expired?: Query<unknown, unknown>) {
        const identity = expired?.state;
        try {
            await clearSessionQueries(client, true);
            if (expired && expired.state === identity) client.setQueryData(expired.queryKey, null);
        } catch (error) {
            notifyError(error);
        }
    }

    const queryCache = new QueryCache({
        onError: (error, query) => {
            if (isCanceledRequest(error)) return;

            // Only the identity read establishes anonymous state; writes still report their failure.
            if (platformSession && isCurrentUserQuery(query) && error instanceof ApiError && error.status === 401) {
                void clearPreviousSession(query);
                return;
            }

            // Suppress repeated polling notifications, never status handling or changed failures.
            let repeated = false;

            if (query.meta?.polling === true) {
                const incident = error instanceof ApiError ? `${error.status}:${error.message}` : error.name;
                repeated = failedQueries.get(query) === incident;
                failedQueries.set(query, incident);
            }

            reportError(error, !repeated);
        },
        onSuccess: (_data, query) => {
            failedQueries.delete(query);
        }
    });

    const client = new QueryClient({
        queryCache,
        defaultOptions: {
            queries: {
                staleTime: 60_000,
                refetchOnWindowFocus: false,
                retry: (failureCount, error) =>
                    !(error instanceof ApiError && error.status >= 400 && error.status < 500) && failureCount < 1
            }
        }
    });

    // Only Platform sessions monitor account switches discovered by a focus refresh.
    if (platformSession) {
        let userId: string | null = null;
        queryCache.subscribe((event) => {
            if (event.type !== 'updated' || event.action.type !== 'success' || !isCurrentUserQuery(event.query)) return;
            // Only a validated identity can trigger an account switch.
            const user = identitySchema.safeParse(event.query.state.data);
            const nextUserId = user.success ? user.data.id : null;

            const changedAccount = userId !== null && nextUserId !== null && userId !== nextUserId;

            // Drop previous-account feedback on identity replacement or logout, without changing session policy.
            if (userId !== null && userId !== nextUserId) resetNotifications();
            userId = nextUserId;

            if (changedAccount) void clearPreviousSession();
        });
    }

    return { client, reportError };
}

async function refreshIdentity(client: QueryClient, notifyError: (cause: unknown) => void) {
    try {
        await client.invalidateQueries({ queryKey: currentUserKey, exact: true }, { cancelRefetch: false });
    } catch (error) {
        notifyError(error);
    }
}

function isCurrentUserQuery({ queryKey }: { queryKey: readonly unknown[] }) {
    return queryKey[0] === currentUserKey[0] && queryKey[1] === currentUserKey[1];
}

/** Identifies anonymous Solution reads, including manifest and JSX source queries. */
export function isPublicSolutionQuery({ queryKey }: { queryKey: readonly unknown[] }): boolean {
    const path = queryKey[1] === 'solution-view' ? queryKey[2] : queryKey[1];

    return queryKey[0] === 'api' && typeof path === 'string' && /^\/api\/v1\/public\/solutions(?:[/?]|$)/u.test(path);
}

/** Cancels and removes session-bound API data from the previous identity. */
export async function clearSessionQueries(client: QueryClient, preserveCurrentUser = false): Promise<void> {
    const identity = client.getQueryData(currentUserKey);

    const isSessionQuery = (query: { queryKey: readonly unknown[] }) =>
        query.queryKey[0] === 'api' &&
        !isPublicSolutionQuery(query) &&
        (!preserveCurrentUser || !isCurrentUserQuery(query));

    // Stop requests from the previous identity before removing their cached results.
    await client.cancelQueries({ predicate: isSessionQuery });

    if (client.getQueryData(currentUserKey) === identity) {
        client.removeQueries({ predicate: isSessionQuery });
    }
}

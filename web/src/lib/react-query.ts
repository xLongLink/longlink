import { type Query, QueryCache, QueryClient, queryOptions } from '@tanstack/react-query';
import type { StandardSchemaV1 } from 'ky';
import { z } from 'zod';

import { api, ApiError, apiOrigin } from '@/lib/api';
import { createErrorReporter, isCanceledRequest } from '@/lib/errors';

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

    const queryCache = new QueryCache({
        onError,
        onSuccess: (_data, query) => {
            failedQueries.delete(query);
        }
    });
    const client = createClient(queryCache);

    function onError(error: Error, query: Query<unknown, unknown>) {
        if (isCanceledRequest(error)) return;

        // Only the identity read establishes anonymous state; writes still report their failure.
        if (platformSession && isCurrentUserQuery(query) && error instanceof ApiError && error.status === 401) {
            void clearPreviousSession(client, notifyError, query);
            return;
        }

        reportError(error, !isRepeatedFailure(failedQueries, query, error));
    }

    function reportError(cause: unknown, shouldNotify = true) {
        if (isCanceledRequest(cause)) return;
        if (platformSession && isPlatformUnauthorized(cause)) void refreshIdentity(client, notifyError);
        notifyError(cause, shouldNotify);
    }

    if (platformSession) {
        watchIdentity(queryCache, resetNotifications, () => {
            void clearPreviousSession(client, notifyError);
        });
    }

    return { client, reportError };
}

function isRepeatedFailure(failures: WeakMap<object, string>, query: Query<unknown, unknown>, error: Error) {
    if (query.meta?.polling !== true) return false;
    const incident = error instanceof ApiError ? `${error.status}:${error.message}` : error.name;
    const repeated = failures.get(query) === incident;
    failures.set(query, incident);
    return repeated;
}

function createClient(queryCache: QueryCache) {
    return new QueryClient({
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
}

function isPlatformUnauthorized(cause: unknown) {
    if (!(cause instanceof ApiError) || cause.status !== 401 || cause.url === '') return false;
    const url = new URL(cause.url);
    return (
        typeof window !== 'undefined' &&
        url.origin === (apiOrigin ?? window.location.origin) &&
        url.pathname.startsWith('/api/v1/')
    );
}

async function clearPreviousSession(
    client: QueryClient,
    notifyError: (cause: unknown) => void,
    expired?: Query<unknown, unknown>
) {
    const identity = expired?.state;
    try {
        await clearSessionQueries(client, true);
        if (expired && expired.state === identity) client.setQueryData(expired.queryKey, null);
    } catch (error) {
        notifyError(error);
    }
}

function watchIdentity(queryCache: QueryCache, resetNotifications: () => void, onSwitch: () => void) {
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

        if (changedAccount) onSwitch();
    });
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
export function isPublicSolutionQuery({ queryKey }: { queryKey: readonly unknown[] }, solutionId?: string): boolean {
    const path = queryKey[1] === 'solution-view' ? queryKey[2] : queryKey[1];
    if (queryKey[0] !== 'api' || typeof path !== 'string') return false;
    const match = /^\/api\/v1\/public\/solutions(?:\/(?<id>[^/?]*)|\?|$)/u.exec(path);
    if (!match) return false;
    const id = match.groups?.id;
    return !solutionId || !id || id.toLowerCase() === solutionId.toLowerCase();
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

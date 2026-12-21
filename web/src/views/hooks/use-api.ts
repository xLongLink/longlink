import { useCallback, useContext } from 'react';
import { RequestContext } from '../capabilities';
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query';

type ApiResult<T> = readonly [T, () => Promise<void>];

/** Loads Solution data with a caller-declared response shape and invalidates the complete request path. */
export function useApi<T = unknown>(path: string): ApiResult<T>;
export function useApi(path: string): ApiResult<unknown> {
    const request = useContext(RequestContext);
    const client = useQueryClient();

    if (!request) throw new Error('useApi requires the Solution runtime');

    // Keep query parameters in cache identity, including pagination and filters.
    const { data } = useSuspenseQuery({ queryKey: ['api', path], queryFn: async () => await request(path) });

    const invalidate = useCallback(
        async () => await client.invalidateQueries({ queryKey: ['api', path], exact: true }),
        [client, path]
    );

    return [data, invalidate];
}

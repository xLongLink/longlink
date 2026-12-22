import { useSuspenseQuery, type UseSuspenseQueryOptions } from '@tanstack/react-query';
import type { StandardSchemaV1, StandardSchemaV1InferOutput } from 'ky';

import { apiQueryOptions } from '@/lib/react-query';

import { useApiInvalidation } from './use-api-invalidation';

/** Returns API-validated data and an awaitable invalidator scoped to the full request path. */
export function useApi<Schema extends StandardSchemaV1>(
    path: string,
    schema: Schema,
    options?: Pick<
        UseSuspenseQueryOptions<
            StandardSchemaV1InferOutput<Schema>,
            Error,
            StandardSchemaV1InferOutput<Schema>,
            readonly ['api', string]
        >,
        'refetchInterval'
    >
): readonly [StandardSchemaV1InferOutput<Schema>, () => Promise<void>] {
    const invalidate = useApiInvalidation(path);

    // A configured interval owns polling notifications even while its callback pauses refetching.
    const { data } = useSuspenseQuery({
        ...options,
        meta: { polling: Boolean(options?.refetchInterval) },
        ...apiQueryOptions(path, schema)
    });

    return [data, invalidate];
}

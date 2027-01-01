import { useSuspenseQuery, type UseSuspenseQueryOptions } from '@tanstack/react-query';
import type { StandardSchemaV1, StandardSchemaV1InferOutput } from 'ky';

import { useApiInvalidation } from '@/lib/hooks/use-api-invalidation';
import { apiQueryOptions } from '@/lib/react-query';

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
        'refetchInterval' | 'staleTime'
    >
): readonly [StandardSchemaV1InferOutput<Schema>, () => Promise<void>] {
    const invalidate = useApiInvalidation(path);

    // A configured interval owns polling notifications even while its callback pauses refetching.
    const { data } = useSuspenseQuery({
        ...apiQueryOptions(path, schema),
        ...options,
        meta: { polling: Boolean(options?.refetchInterval) }
    });

    return [data, invalidate];
}

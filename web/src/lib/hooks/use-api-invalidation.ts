import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';

export function useApiInvalidation(path: string) {
    const client = useQueryClient();
    return useCallback(
        async () => await client.invalidateQueries({ queryKey: ['api', path], exact: true }),
        [client, path]
    );
}

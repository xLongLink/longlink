import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

export function useApiInvalidation(path: string) {
    const client = useQueryClient();
    return useCallback(
        async () => await client.invalidateQueries({ queryKey: ['api', path], exact: true }),
        [client, path]
    );
}

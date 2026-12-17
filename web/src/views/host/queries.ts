import * as host from '@/views/host';
import { queryOptions } from '@tanstack/react-query';
import { resolveRequestUrl } from '@xlonglink/core/views/lib/url';

export function viewSourceOptions(viewsUrl: string, requestBaseUrl: string, path: string) {
    return queryOptions({
        queryKey: ['api', 'solution-view', viewsUrl, path],
        staleTime: 60_000,
        retry: false,
        queryFn: async ({ signal }) => {
            const viewUrl = resolveRequestUrl(requestBaseUrl, path);
            const body = await host.load(viewUrl, { headers: { Accept: 'text/plain' }, signal });

            return body.text();
        }
    });
}

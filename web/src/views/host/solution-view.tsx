import * as host from '@/views/host';
import { resolveRequestUrl } from '@/lib/url';
import { JsxView } from '@/views/host/jsx-view';
import { useQuery } from '@tanstack/react-query';
import type { ViewRuntime } from '@/views/manifest';
import { Spinner } from '@/components/shadcn/spinner';
import { Button } from '@/components/longlink/action/button';
import { PageError, PageLoading } from '@/components/ui/utils';

/** Loads one routed View using its Solution's verified runtime. */
export function SolutionView({
    path,
    viewsUrl,
    runtime,
    requestBaseUrl,
    kernel,
    runtimeError,
    refetchRuntime,
    params,
    navigationBaseUrl
}: {
    path: string;
    viewsUrl: string;
    runtime: ViewRuntime;
    requestBaseUrl: string;
    kernel: { script: string; styles: string } | undefined;
    runtimeError: Error | null;
    refetchRuntime: () => Promise<unknown>;
    params: Record<string, string>;
    navigationBaseUrl: string;
}) {
    const {
        data: source,
        error: sourceError,
        refetch: refetchSource
    } = useQuery({
        queryKey: ['api', 'solution-view', viewsUrl, path],
        queryFn: async ({ signal }) => {
            const viewUrl = resolveRequestUrl(requestBaseUrl, path);
            const body = await host.load(viewUrl, { headers: { Accept: 'text/plain' }, signal });

            return body.text();
        },
        retry: false
    });

    if (source === undefined && sourceError)
        return (
            <PageError description="The view could not be loaded." title="Unable to load this view">
                <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                        void refetchSource();
                        if (runtimeError) void refetchRuntime();
                    }}
                >
                    Retry
                </Button>
            </PageError>
        );

    if (source !== undefined && runtimeError)
        return (
            <PageError
                title="Unable to load this View"
                description="The View runtime assets could not be loaded or did not match the manifest."
            >
                <Button type="button" variant="outline" onClick={() => void refetchRuntime()}>
                    Retry
                </Button>
            </PageError>
        );

    if (source !== undefined && kernel)
        return (
            <JsxView
                source={source}
                params={params}
                requestBaseUrl={requestBaseUrl}
                navigationBaseUrl={navigationBaseUrl}
                runtime={runtime}
                kernel={kernel}
            />
        );

    if (source !== undefined) return <PageLoading label="Preparing View" />;

    return (
        <div className="flex min-h-(--page-content-height) w-full min-w-0 items-center justify-center">
            <Spinner className="motion-reduce:animate-none" />
        </div>
    );
}

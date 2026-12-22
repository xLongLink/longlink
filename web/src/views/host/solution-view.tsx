import { useQuery } from '@tanstack/react-query';
import { DashboardLoading } from '@xlonglink/core/layouts';
import { Button } from '@xlonglink/core/ui';
import { useEffect, useEffectEvent } from 'react';
import { useParams } from 'react-router';

import { PageError } from '@/components/ui/utils';
import * as host from '@/views/host';
import { loadKernel } from '@/views/host/assets';
import { JsxView } from '@/views/host/jsx-view';
import { viewSourceOptions } from '@/views/host/queries';
import type { ViewRuntime } from '@/views/manifest';

import { reportStartupFailure } from './sandbox';

function useViewKernel(requestBaseUrl: string, runtime: ViewRuntime, routePath: string) {
    const {
        data: kernel,
        error: runtimeError,
        refetch: refetchRuntime
    } = useQuery({
        queryKey: ['view-runtime', requestBaseUrl, runtime],
        staleTime: Infinity,
        retry: false,
        queryFn: async ({ signal }) => await loadKernel(requestBaseUrl, runtime, signal)
    });

    const recoverRuntime = useEffectEvent(() => {
        if (runtimeError) void refetchRuntime();
    });

    useEffect(() => {
        recoverRuntime();
        // oxlint-disable-next-line react-hooks/exhaustive-effect-dependencies -- Retry failed assets on navigation, never on the failure itself.
    }, [routePath]);

    useEffect(() => {
        // Report only the failure stage and error type, never source or response data.
        if (runtimeError) reportStartupFailure('assets', runtimeError.name);
    }, [runtimeError]);

    return { kernel, runtimeError, refetchRuntime };
}

function ViewFailure({ title, description, retry }: { title: string; description: string; retry: () => void }) {
    return (
        <PageError title={title} description={description}>
            <Button type="button" variant="outline" onClick={retry}>
                Retry
            </Button>
        </PageError>
    );
}

interface SolutionViewProps {
    path: string;
    viewsUrl: string;
    runtime: ViewRuntime;
    requestBaseUrl: string;
    params: Record<string, string>;
    navigationBaseUrl: string;
}

/** Loads one routed View using its Solution's verified runtime. */
export function SolutionView(props: SolutionViewProps) {
    const { path, viewsUrl, runtime, requestBaseUrl, params, navigationBaseUrl } = props;
    const { '*': routePath = '' } = useParams();

    const { kernel, runtimeError, refetchRuntime } = useViewKernel(requestBaseUrl, runtime, routePath);
    const {
        data: source,
        error: sourceError,
        refetch: refetchSource
    } = useQuery(viewSourceOptions(viewsUrl, requestBaseUrl, path));

    if (source === undefined && sourceError)
        return (
            <ViewFailure
                description="The view could not be loaded."
                title="Unable to load this view"
                retry={() => {
                    void refetchSource();
                    if (runtimeError) void refetchRuntime();
                }}
            />
        );
    if (source !== undefined && runtimeError)
        return (
            <ViewFailure
                title="Unable to load this View"
                description={host.STARTUP_FAILURES.assets}
                retry={() => {
                    void refetchRuntime();
                }}
            />
        );

    if (source !== undefined && kernel)
        return (
            <JsxView
                key={JSON.stringify([viewsUrl, navigationBaseUrl, path, runtime, routePath])}
                source={source}
                params={params}
                requestBaseUrl={requestBaseUrl}
                navigationBaseUrl={navigationBaseUrl}
                runtime={runtime}
                kernel={kernel}
            />
        );

    return <DashboardLoading label={source === undefined ? undefined : 'Preparing View'} />;
}

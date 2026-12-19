import * as host from '@/views/host';
import { requestUrl } from '@/views/url';
import { useParams } from 'react-router';
import { JsxView } from '@/views/host/jsx-view';
import { useQuery } from '@tanstack/react-query';
import { Button, Spinner } from '@xlonglink/core';
import { useEffect, useEffectEvent } from 'react';
import { sha256Hex } from '@/views/host/integrity';
import type { ViewRuntime } from '@/views/manifest';
import { viewSourceOptions } from '@/views/host/queries';
import { PageError, PageLoading } from '@/components/ui/utils';

/** Loads one routed View using its Solution's verified runtime. */
export function SolutionView({
    path,
    viewsUrl,
    runtime,
    requestBaseUrl,
    params,
    navigationBaseUrl
}: {
    path: string;
    viewsUrl: string;
    runtime: ViewRuntime;
    requestBaseUrl: string;
    params: Record<string, string>;
    navigationBaseUrl: string;
}) {
    const { '*': routePath = '' } = useParams();
    const {
        data: kernel,
        error: runtimeError,
        refetch: refetchRuntime
    } = useQuery({
        queryKey: ['view-runtime', requestBaseUrl, runtime],
        staleTime: Infinity,
        retry: false,
        queryFn: async ({ signal }) => {
            // Load the declared runtime only within its Solution proxy.
            const urls = ['views/runtime.js', 'views/runtime.css'].map((asset) => {
                const url = new URL(requestUrl(requestBaseUrl, asset), window.location.origin);
                url.searchParams.set('v', runtime.version);

                return url.href;
            });

            const [script, styles] = await Promise.all(
                urls.map(async (url) => {
                    const body = await host.load(url, { signal });

                    return body.text();
                })
            );

            // Reject stale or mixed runtime assets instead of silently rendering with the wrong components.
            const content = `${script}\n${styles}\n${JSON.stringify(runtime.modules)}`;
            const version = await sha256Hex(new TextEncoder().encode(content));

            if (version !== runtime.version) throw new Error('The Solution View runtime does not match its manifest');

            return { script, styles, modules: new Map<string, string>() };
        }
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
        if (import.meta.env.DEV && runtimeError) console.error('View startup failed: assets', runtimeError.name);
    }, [runtimeError]);

    const {
        data: source,
        error: sourceError,
        refetch: refetchSource
    } = useQuery(viewSourceOptions(viewsUrl, requestBaseUrl, path));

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
            <PageError title="Unable to load this View" description={host.STARTUP_FAILURES.assets}>
                <Button type="button" variant="outline" onClick={() => void refetchRuntime()}>
                    Retry
                </Button>
            </PageError>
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

    if (source !== undefined) return <PageLoading label="Preparing View" />;

    return (
        <div className="flex min-h-(--page-content-height) w-full min-w-0 items-center justify-center">
            <Spinner />
        </div>
    );
}

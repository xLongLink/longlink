import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Dashboard, DashboardLoading, type DashboardProps } from '@xlonglink/core/layouts';
import { Button, Icon, Stack } from '@xlonglink/core/ui';
import { startCase } from 'es-toolkit/compat';
import { FileText } from 'lucide-react';
import { dynamicIconImports, type IconName } from 'lucide-react/dynamic';
import type { ReactNode } from 'react';
import { matchRoutes, Navigate, useParams } from 'react-router';

import { Home, Navigation } from '@/components/ui/navigation';
import { PageError } from '@/components/ui/utils';
import * as host from '@/views/host';
import { viewSourceOptions } from '@/views/host/queries';
import { SolutionView } from '@/views/host/solution-view';
import { manifestSchema } from '@/views/manifest';
import type { DevelopmentUser } from '@/views/manifest';
import { resolveNavigationUrl } from '@/views/url';

const EMPTY_VIEWS = [] as const;

function isIconName(name: string): name is IconName {
    return Object.hasOwn(dynamicIconImports, name);
}

/** Formats a View filename, including dynamic parameter files, as its display title. */
function viewLabel(path: string): string {
    // SDK paths omit the extension; custom manifests may retain it.
    const filename = path.slice(path.lastIndexOf('/') + 1).replace(/\.jsx$/u, '');

    return startCase(filename.replace(/^\[(?<name>.*)\]$/u, '$<name>'));
}

function useSolutionRoute(viewsUrl: string, navigationBaseUrl: string) {
    const { '*': routePath = '' } = useParams();
    const {
        data: manifest,
        error: viewsError,
        refetch: refetchManifest
    } = useQuery({
        queryKey: ['api', viewsUrl],
        queryFn: async ({ signal }) => {
            const body = await host.load(viewsUrl, { signal });
            const data: unknown = await body.json();

            return manifestSchema.parse(data);
        }
    });

    const views = manifest?.views ?? EMPTY_VIEWS;

    const match = matchRoutes(
        views.map((view) => ({ path: view.route, view })),
        `/${routePath}`
    )?.[0];
    const isNotFound = manifest !== undefined && routePath.length > 0 && match === undefined;
    return {
        manifest,
        match,
        isNotFound,
        viewsError,
        refetchManifest,
        viewsUrl,
        navigationBaseUrl,
        routePath,
        requestBaseUrl: assetBase(viewsUrl)
    };
}

type SolutionRoute = ReturnType<typeof useSolutionRoute>;

function assetBase(viewsUrl: string) {
    const viewsLocation = new URL(viewsUrl, 'https://solution.invalid');
    const requestBaseLocation = new URL('.', viewsLocation);
    return viewsUrl.startsWith('/') ? requestBaseLocation.pathname : requestBaseLocation.toString();
}

function useSolutionTabs({ manifest, viewsUrl, requestBaseUrl, navigationBaseUrl }: SolutionRoute) {
    const client = useQueryClient();
    async function prefetchView(path: string) {
        try {
            await client.query(viewSourceOptions(viewsUrl, requestBaseUrl, path));
        } catch {
            // Navigation handles failures when the user opens the view.
        }
    }

    // Build one static navigation target per solution tab.
    return (
        manifest?.tabs.map((tab) => {
            const view = manifest.views.find((candidate) => candidate.route === tab.route);
            return {
                route: tab.route,
                href: resolveNavigationUrl(navigationBaseUrl, tab.route),
                label: tab.label ?? viewLabel(view?.path ?? tab.route),
                // SAFETY: The icon loader checks manifest names against Lucide's catalog and falls back for unknown names.
                icon:
                    tab.icon !== undefined && isIconName(tab.icon) ? (
                        <Icon icon={tab.icon} size="sm" />
                    ) : (
                        <FileText aria-hidden="true" size={16} />
                    ),
                handlePrefetch: () => {
                    if (!view) return;
                    void prefetchView(view.path);
                }
            };
        }) ?? []
    );
}

function pageTitle(
    { match, isNotFound }: SolutionRoute,
    tabs: ReturnType<typeof useSolutionTabs>,
    fallbackTitle?: string
) {
    const activeView = match?.route.view;

    const activeViewTitle = activeView
        ? (tabs.find((tab) => tab.route === activeView.route)?.label ?? viewLabel(activeView.path))
        : undefined;
    const title = isNotFound ? 'Page Not Found' : (activeViewTitle ?? fallbackTitle);
    return title === undefined || title === '' ? 'LongLink' : `${title} | LongLink`;
}

function ViewContent({ route }: { route: SolutionRoute }) {
    const { match, manifest, isNotFound, viewsError, refetchManifest, viewsUrl, navigationBaseUrl, requestBaseUrl } =
        route;
    if (isNotFound) {
        return <PageError description="This page doesn't exist or isn't available." title="We can't find that page" />;
    }
    if (viewsError) {
        return (
            <PageError description="The solution definition could not be loaded." title="Unable to load this solution">
                <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                        void refetchManifest();
                    }}
                >
                    Retry
                </Button>
            </PageError>
        );
    }
    if (match && manifest) {
        return (
            <SolutionView
                path={match.route.view.path}
                viewsUrl={viewsUrl}
                navigationBaseUrl={navigationBaseUrl}
                params={Object.fromEntries(
                    Object.entries(match.params).filter((entry): entry is [string, string] => entry[1] !== undefined)
                )}
                runtime={manifest.runtime}
                requestBaseUrl={requestBaseUrl}
            />
        );
    }
    if (manifest) {
        return (
            <PageError
                description="The solution did not expose any views to render."
                title="Unexpected solution response"
            />
        );
    }
    return <DashboardLoading />;
}

type SolutionPageProps = Pick<DashboardProps, 'sidebarHeader' | 'sidebarFooter' | 'breadcrumb'> & {
    developmentFooter?: (users: readonly DevelopmentUser[]) => ReactNode;
    fallbackTitle?: string;
    navigationBaseUrl?: string;
    viewsUrl?: string;
};

/** Resolves the current manifest-defined View and renders its page frame. */
export function SolutionPage({
    sidebarFooter,
    breadcrumb,
    developmentFooter,
    fallbackTitle,
    navigationBaseUrl = '/',
    sidebarHeader,
    viewsUrl = '/views.json'
}: SolutionPageProps) {
    const route = useSolutionRoute(viewsUrl, navigationBaseUrl);
    const tabs = useSolutionTabs(route);
    const { manifest, routePath, match } = route;
    const developmentUsers = manifest?.development_users ?? [];

    // Keep wordmark navigation on the solution's first page.
    const homeHref = tabs[0]?.href ?? navigationBaseUrl;

    // The browser never requests the solution server root, so mirror its redirect client-side.
    if (!routePath && tabs.length > 0) {
        return <Navigate replace to={tabs[0].href} />;
    }

    return (
        <Dashboard
            sidebarFooter={
                developmentUsers.length > 0 && developmentFooter ? developmentFooter(developmentUsers) : sidebarFooter
            }
            breadcrumb={breadcrumb}
            sidebarHeader={sidebarHeader ?? <Home href={homeHref} />}
            navigation={<Navigation tabs={tabs} />}
        >
            <title>{pageTitle(route, tabs, fallbackTitle)}</title>
            <Stack fill container={match?.route.view.width === 'wide' ? 'full' : 1056} gap={0} padding={2}>
                <ViewContent route={route} />
            </Stack>
        </Dashboard>
    );
}

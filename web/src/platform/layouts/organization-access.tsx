import { useIsFetching, useQuery } from '@tanstack/react-query';
import { DashboardLoading } from '@xlonglink/core/layouts';
import { Spinner } from '@xlonglink/core/ui';
import { Outlet, useLocation, useParams } from 'react-router';
import type { z } from 'zod';

import { ApiBoundary } from '@/components/api';
import NotFoundLayout from '@/components/layouts/not-found';
import { PageError } from '@/components/ui/utils';
import { ApiError } from '@/lib/api';
import { zOrganizationTagResponse, zUserOrganizationMembership } from '@/lib/generated/platform-api-v1/zod.gen';
import { apiQueryOptions } from '@/lib/react-query';

export type OrganizationContext = z.output<typeof zUserOrganizationMembership> & {
    tags: z.output<typeof zOrganizationTagResponse>[] | undefined;
    activeTag: z.output<typeof zOrganizationTagResponse> | undefined;
};

export default function OrganizationAccess() {
    const { organization = '', solution } = useParams();
    const resource = solution ? 'solution' : 'organization';
    return (
        <main data-editor-settings={solution ? undefined : ''} className="flex min-w-0 grow flex-col">
            <ApiBoundary
                key={organization}
                fallback={<DashboardLoading label={`Loading ${resource}`} />}
                fallbackRender={({ error }) =>
                    error instanceof ApiError && error.status === 404 ? (
                        <NotFoundLayout />
                    ) : (
                        <PageError
                            description={`We couldn't load this ${resource}.`}
                            title={`Unable to load ${resource}`}
                        />
                    )
                }
            >
                <Membership base={`/api/v1/organizations/${encodeURIComponent(organization)}`} solution={!!solution} />
            </ApiBoundary>
        </main>
    );
}

function Membership({ base, solution }: { base: string; solution: boolean }) {
    const { data: membership } = useQuery({
        ...apiQueryOptions(base, zUserOrganizationMembership),
        staleTime: 1000,
        throwOnError: (_error, query) => query.state.data === undefined
    });
    const { data: tags } = useQuery({
        ...apiQueryOptions(`${base}/tags`, zOrganizationTagResponse.array()),
        enabled: !!membership && !solution,
        staleTime: 1000,
        throwOnError: (_error, query) => query.state.data === undefined
    });
    const fetching = useIsFetching({
        predicate: ({ queryKey: [scope, path] }) =>
            scope === 'api' && typeof path === 'string' && (path === base || path.startsWith(`${base}/`))
    });
    const location = useLocation();
    if (!membership) return <DashboardLoading label={solution ? 'Loading solution' : 'Loading organization'} />;
    const requested = new URLSearchParams(location.search).get('tag');
    const activeTag = tags?.find((tag) => tag.id === requested) ?? tags?.[0];
    return (
        <>
            {fetching > 0 && <Spinner label="Refreshing organization" />}
            <ApiBoundary fallback={<DashboardLoading label={solution ? 'Loading solution' : 'Loading organization'} />}>
                <Outlet key={membership.role} context={{ ...membership, tags, activeTag }} />
            </ApiBoundary>
        </>
    );
}

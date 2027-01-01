import { useIsFetching, useQuery } from '@tanstack/react-query';
import { DashboardLoading } from '@xlonglink/core/layouts';
import { Spinner } from '@xlonglink/core/ui';
import { Outlet, useParams } from 'react-router';
import type { z } from 'zod';

import { ApiBoundary } from '@/components/api';
import NotFoundLayout from '@/components/layouts/not-found';
import { PageError } from '@/components/ui/utils';
import { ApiError } from '@/lib/api';
import { zUserOrganizationMembership } from '@/lib/generated/platform-api-v1/zod.gen';
import { apiQueryOptions } from '@/lib/react-query';

export type OrganizationContext = z.output<typeof zUserOrganizationMembership>;

export default function OrganizationAccess() {
    const { organization = '' } = useParams();
    return (
        <main data-editor-settings="" className="flex min-w-0 grow flex-col">
            <ApiBoundary
                key={organization}
                fallback={<DashboardLoading label="Loading organization" />}
                fallbackRender={({ error }) =>
                    error instanceof ApiError && error.status === 404 ? (
                        <NotFoundLayout />
                    ) : (
                        <PageError
                            description="We couldn't load this organization."
                            title="Unable to load organization"
                        />
                    )
                }
            >
                <Membership base={`/api/v1/organizations/${encodeURIComponent(organization)}`} />
            </ApiBoundary>
        </main>
    );
}

function Membership({ base }: { base: string }) {
    const { data: membership } = useQuery({
        ...apiQueryOptions(base, zUserOrganizationMembership),
        staleTime: 1000,
        throwOnError: (_error, query) => query.state.data === undefined
    });
    const fetching = useIsFetching({
        predicate: ({ queryKey: [scope, path] }) =>
            scope === 'api' && typeof path === 'string' && (path === base || path.startsWith(`${base}/`))
    });
    if (!membership) return <DashboardLoading label="Loading organization" />;
    return (
        <>
            {fetching > 0 && <Spinner label="Refreshing organization" />}
            <Outlet key={membership.role} context={membership} />
        </>
    );
}

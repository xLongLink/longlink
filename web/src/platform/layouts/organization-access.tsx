import { useQuery } from '@tanstack/react-query';
import { Dashboard, DashboardLoading } from '@xlonglink/core/layouts';
import { Outlet, useParams } from 'react-router';

import { ApiBoundary } from '@/components/api';
import NotFoundLayout from '@/components/layouts/not-found';
import { PageError } from '@/components/ui/utils';
import { ApiError } from '@/lib/api';
import { zUserOrganizationMembership } from '@/lib/generated/platform-api-v1/zod.gen';
import { apiQueryOptions } from '@/lib/react-query';
import { OrganizationFrame } from '@/platform/layouts/organization';

/** Resolves organization access before either organization or Solution pages mount. */
export default function OrganizationAccess() {
    const { organization = '', solution } = useParams();
    const solutionRoute = solution !== undefined;
    const resource = solutionRoute ? 'solution' : 'organization';

    return (
        <ApiBoundary
            key={organization}
            fallback={
                solutionRoute ? (
                    <>
                        <title>Solution | LongLink</title>
                        <Dashboard loading="Loading solution" />
                    </>
                ) : (
                    <OrganizationFrame organization={{ id: organization }} sidebarHeader={null}>
                        <DashboardLoading label="Loading organization" />
                    </OrganizationFrame>
                )
            }
            fallbackRender={({ error }) => {
                const content =
                    error instanceof ApiError && error.status === 404 ? (
                        <NotFoundLayout />
                    ) : (
                        <>
                            {solutionRoute && <title>Solution | LongLink</title>}
                            <PageError
                                description={`We couldn't load this ${resource}.`}
                                title={`Unable to load ${resource}`}
                            />
                        </>
                    );

                return solutionRoute ? (
                    content
                ) : (
                    <OrganizationFrame organization={{ id: organization }}>{content}</OrganizationFrame>
                );
            }}
        >
            <OrganizationMembership organization={organization} solutionRoute={solutionRoute} />
        </ApiBoundary>
    );
}

/** Supplies the resolved membership to the active route branch. */
function OrganizationMembership({ organization, solutionRoute }: { organization: string; solutionRoute: boolean }) {
    const { data: membership } = useQuery({
        ...apiQueryOptions(`/api/v1/organizations/${encodeURIComponent(organization)}`, zUserOrganizationMembership),
        staleTime: 1000,
        throwOnError: (_error, query) => query.state.data === undefined
    });

    if (solutionRoute && !membership) return <Dashboard loading="Loading solution" />;

    return <Outlet context={membership} />;
}

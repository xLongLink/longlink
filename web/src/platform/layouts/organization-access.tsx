import { useQuery } from '@tanstack/react-query';
import { CardLayout } from '@xlonglink/core/layouts';
import { Stack } from '@xlonglink/core/ui';
import { Outlet, useParams } from 'react-router';

import { ApiBoundary } from '@/components/api';
import NotFoundLayout from '@/components/layouts/not-found';
import { Home } from '@/components/ui/navigation';
import { PageError } from '@/components/ui/utils';
import { ApiError } from '@/lib/api';
import { zUserOrganizationMembership } from '@/lib/generated/platform-api-v1/zod.gen';
import { apiQueryOptions } from '@/lib/react-query';

import { organizationControls, OrganizationDashboard } from './organization';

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
                        <CardLayout loading="Loading solution" />
                    </>
                ) : (
                    <CardLayout {...organizationControls({ id: organization })} loading="Loading organization" />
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
                    <CardLayout {...organizationControls({ id: organization })} sidebarHeader={<Home />}>
                        <Stack fill container={1056} gap={8} padding={2}>
                            {content}
                        </Stack>
                    </CardLayout>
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

    if (!solutionRoute) return <OrganizationDashboard organization={organization} membership={membership} />;

    return membership ? <Outlet context={membership} /> : <CardLayout loading="Loading solution" />;
}

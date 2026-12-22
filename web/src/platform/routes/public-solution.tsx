import { useQuery } from '@tanstack/react-query';
import { Breadcrumbs } from '@xlonglink/core/ui';
import { useParams } from 'react-router';
import { z } from 'zod';

import NotFoundLayout from '@/components/layouts/not-found';
import { PublicAccount } from '@/components/ui/public-account';
import { PageLoading } from '@/components/ui/utils';
import { ApiError } from '@/lib/api';
import { zPublicSolution } from '@/lib/generated/platform-api-v1/zod.gen';
import { apiQueryOptions } from '@/lib/react-query';
import { SolutionPage } from '@/views/host/solution-page';

const publicRouteSchema = z.object({ organization: z.uuid(), solution: z.uuid() });

/** Reads public metadata independently of organization membership. */
export default function PublicSolution() {
    const params = useParams();
    const route = publicRouteSchema.safeParse(params);
    const {
        data: solution,
        isPending,
        isError
    } = useQuery({
        ...apiQueryOptions(`/api/v1/public/solutions/${encodeURIComponent(params.solution ?? '')}`, zPublicSolution),
        enabled: route.success,
        throwOnError: (error) => !(error instanceof ApiError && error.status === 404)
    });

    if (!route.success) return <NotFoundLayout />;
    if (isPending) return <PageLoading fullscreen label="Loading solution" />;
    if (isError || solution.organization.id !== route.data.organization.toLowerCase()) return <NotFoundLayout />;

    return (
        <SolutionPage
            key={solution.id}
            action={<PublicAccount />}
            breadcrumb={<Breadcrumbs items={[{ label: 'Explore', href: '/explore/' }, { label: solution.name }]} />}
            fallbackTitle={solution.name}
            navigationBaseUrl={`/${solution.organization.id}/${solution.id}`}
            viewsUrl={`/api/v1/public/solutions/${solution.id}/proxy/views.json`}
        />
    );
}

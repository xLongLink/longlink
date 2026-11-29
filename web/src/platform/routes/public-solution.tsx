import { z } from 'zod';
import { ApiError } from '@/lib/api';
import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { PageLoading } from '@/components/ui/utils';
import { apiQueryOptions } from '@/lib/react-query';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { SolutionPage } from '@/views/host/solution-page';
import NotFoundLayout from '@/components/layouts/not-found';
import { PublicAccount } from '@/components/ui/public-account';
import { zPublicSolution } from '@/lib/generated/platform-api-v1/zod.gen';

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
    if (isPending) return <PageLoading label="Loading solution" />;
    if (isError || solution.organization.id !== route.data.organization.toLowerCase()) return <NotFoundLayout />;

    return (
        <SolutionPage
            key={solution.id}
            action={<PublicAccount />}
            breadcrumb={<Breadcrumbs items={[{ label: 'Solutions', href: '/explore' }, { label: solution.name }]} />}
            formatTitle={(title) => `${title ?? solution.name} | LongLink`}
            navigationBaseUrl={`/${solution.organization.id}/${solution.id}`}
            viewsUrl={`/api/v1/public/solutions/${solution.id}/proxy/views.json`}
        />
    );
}

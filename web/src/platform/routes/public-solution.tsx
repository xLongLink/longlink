import { useQuery } from '@tanstack/react-query';
import { DashboardLoading } from '@xlonglink/core/layouts';
import { useParams } from 'react-router';
import { z } from 'zod';

import NotFoundLayout from '@/components/layouts/not-found';
import { ApiError } from '@/lib/api';
import { zPublicSolution } from '@/lib/generated/platform-api-v1/zod.gen';
import { apiQueryOptions } from '@/lib/react-query';
import SolutionEditor from '@/platform/workspaces/solution-editor';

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
    if (isPending) return <DashboardLoading fullPage label="Loading solution" />;
    if (isError || solution.organization.id !== route.data.organization.toLowerCase()) return <NotFoundLayout />;

    return (
        <SolutionEditor id={solution.id} name={solution.name} base={`/api/v1/public/solutions/${solution.id}/proxy`} />
    );
}

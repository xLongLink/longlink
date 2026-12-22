import { useSuspenseQuery } from '@tanstack/react-query';
import { z } from 'zod';

import { zOrganizationSolutionSummary } from '@/lib/generated/platform-api-v1/zod.gen';
import { useApi } from '@/lib/hooks/use-api';
import { apiQueryOptions } from '@/lib/react-query';

export type Solution = z.output<typeof zOrganizationSolutionSummary>;

export function useSolutionLogs(solutionId: string) {
    const options = apiQueryOptions(`/api/v1/solutions/${solutionId}/logs`, z.array(z.string()));
    return useSuspenseQuery(options);
}

export function isDeploying(solution: Solution) {
    return solution.status === 'creating' || solution.deployment_pending;
}

/** Loads organization Solutions, refreshing only while a deployment is pending. */
export function useOrganizationSolutions(organizationId: string) {
    return useApi(`/api/v1/organizations/${organizationId}/solutions`, zOrganizationSolutionSummary.array(), {
        refetchInterval: (query) => (query.state.data?.some(isDeploying) === true ? 5000 : false)
    });
}

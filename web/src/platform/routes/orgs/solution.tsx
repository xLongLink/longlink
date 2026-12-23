import { CardLayout } from '@xlonglink/core/layouts';
import { Box, CodeBlock, Empty, Heading, Stack, Text } from '@xlonglink/core/ui';
import { useOutletContext, useParams } from 'react-router';
import type { z } from 'zod';

import { ApiBoundary } from '@/components/api';
import NotFoundLayout from '@/components/layouts/not-found';
import { Home } from '@/components/ui/navigation';
import { OrganizationBreadcrumb } from '@/components/ui/organization-breadcrumb';
import { OrganizationSwitcher } from '@/components/ui/organization-switcher';
import type { zUserOrganizationMembership } from '@/lib/generated/platform-api-v1/zod.gen';
import { type Solution, useOrganizationSolutions, useSolutionLogs } from '@/platform/hooks/use-organization-solutions';
import * as permissions from '@/platform/permissions';
import { ProfileMenu } from '@/platform/profile';
import { SolutionPage } from '@/views/host/solution-page';

type Membership = z.output<typeof zUserOrganizationMembership>;

function DeploymentStatus({ solutionAccess, membership }: { solutionAccess: Solution; membership: Membership }) {
    const canMaintain = permissions.canMaintain(membership.role);

    const deploymentNotice =
        solutionAccess.status === 'creating'
            ? { description: 'Please try again in a moment.', title: 'Solution is being deployed' }
            : {
                  description: 'Review the failed operation in the Platform administration area.',
                  title: 'Solution deployment failed'
              };
    const notice = (
        <div role="alert">
            <Empty title={<h1>{deploymentNotice.title}</h1>} description={deploymentNotice.description} />
        </div>
    );

    return (
        <>
            <title>{`${solutionAccess.name} | LongLink`}</title>
            <Stack fill container={1200} padding={6} justify={solutionAccess.status === 'failed' ? 'start' : 'center'}>
                {solutionAccess.status === 'failed' && canMaintain ? (
                    <ApiBoundary fallback={<Text tone="muted">Loading pod logs…</Text>} fallbackRender={() => notice}>
                        <DeploymentLogs key={solutionAccess.id} solutionId={solutionAccess.id} />
                    </ApiBoundary>
                ) : (
                    notice
                )}
            </Stack>
        </>
    );
}

/** Renders one proxy-backed organization solution after membership resolves. */
export default function OrganizationSolution() {
    const { solution = '' } = useParams();
    const membership = useOutletContext<Membership>();

    const [solutions] = useOrganizationSolutions(membership.organization.id);

    // Keep the solution lookup and its existence check together.
    const solutionAccess = solutions.find((item) => item.id === solution);

    if (!solutionAccess) {
        return <NotFoundLayout />;
    }

    const navigation = {
        sidebarFooter: <ProfileMenu />,
        breadcrumb: <OrganizationBreadcrumb organization={membership.organization} solutionName={solutionAccess.name} />
    };

    if (solutionAccess.status === 'creating' || solutionAccess.status === 'failed') {
        return (
            <CardLayout {...navigation} sidebarHeader={<Home />}>
                <DeploymentStatus solutionAccess={solutionAccess} membership={membership} />
            </CardLayout>
        );
    }

    return (
        <SolutionPage
            {...navigation}
            sidebarHeader={<OrganizationSwitcher organization={membership.organization} />}
            fallbackTitle={solutionAccess.name}
            navigationBaseUrl={`/orgs/${membership.organization.id}/solutions/${solution}`}
            viewsUrl={`/api/v1/solutions/${solutionAccess.id}/proxy/views.json`}
        />
    );
}

/** Reads failed-deployment logs only for authorized maintainers. */
function DeploymentLogs({ solutionId }: { solutionId: string }) {
    const { data: logs } = useSolutionLogs(solutionId);

    return (
        <Stack gap={2}>
            <Heading level={1}>Solution deployment has failed</Heading>
            {logs.length > 0 ? (
                <Box maxHeight="60vh" overflow="auto" role="region" aria-label="Deployment logs" tabIndex={0}>
                    <CodeBlock code={logs.join('\n')} copyable showLineNumbers />
                </Box>
            ) : (
                <Text tone="muted">No pod logs are available for this deployment.</Text>
            )}
        </Stack>
    );
}

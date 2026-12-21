import type { z } from 'zod';
import { ApiBoundary } from '@/components/api';
import { ProfileMenu } from '@/platform/profile';
import { Snippet } from '@/components/ui/snippet';
import Platform from '@/components/layouts/platform';
import * as permissions from '@/platform/permissions';
import { SolutionPage } from '@/views/host/solution-page';
import { useParams, useOutletContext } from 'react-router';
import NotFoundLayout from '@/components/layouts/not-found';
import { Box, Text, Stack, Empty, Heading } from '@xlonglink/core/ui';
import { OrganizationSwitcher } from '@/components/ui/organization-switcher';
import { OrganizationBreadcrumb } from '@/components/ui/organization-breadcrumb';
import type { zUserOrganizationMembership } from '@/lib/generated/platform-api-v1/zod.gen';
import { useSolutionLogs, useOrganizationSolutions } from '@/platform/hooks/use-organization-solutions';

type Access = ReturnType<typeof useOrganizationSolutions>[0][number];
type Membership = z.output<typeof zUserOrganizationMembership>;

function DeploymentStatus({ solutionAccess, membership }: { solutionAccess: Access; membership: Membership }) {
    const action = <ProfileMenu />;

    const breadcrumb = (
        <OrganizationBreadcrumb organization={membership.organization} solutionName={solutionAccess.name} />
    );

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
        <Platform action={action} breadcrumb={breadcrumb}>
            <title>{`${solutionAccess.name} | LongLink`}</title>
            <Box
                justify="center"
                align={solutionAccess.status === 'failed' ? 'start' : 'center'}
                padding={6}
                minHeight="calc(100vh - 14rem)"
            >
                <Box width="100%" maxWidth={1200}>
                    {solutionAccess.status === 'failed' && canMaintain ? (
                        <ApiBoundary
                            fallback={<Text tone="muted">Loading pod logs…</Text>}
                            fallbackRender={() => notice}
                        >
                            <DeploymentLogs key={solutionAccess.id} solutionId={solutionAccess.id} />
                        </ApiBoundary>
                    ) : (
                        notice
                    )}
                </Box>
            </Box>
        </Platform>
    );
}

/** Renders one proxy-backed organization solution after membership resolves. */
export default function OrganizationSolution() {
    const { solution = '' } = useParams();
    const membership = useOutletContext<z.output<typeof zUserOrganizationMembership>>();

    const [solutions] = useOrganizationSolutions(membership.organization.id);

    // Keep the solution lookup and its existence check together.
    const solutionAccess = solutions.find((item) => item.id === solution);

    if (!solutionAccess) {
        return <NotFoundLayout />;
    }

    if (solutionAccess.status === 'creating' || solutionAccess.status === 'failed') {
        return <DeploymentStatus solutionAccess={solutionAccess} membership={membership} />;
    }
    const breadcrumb = (
        <OrganizationBreadcrumb organization={membership.organization} solutionName={solutionAccess.name} />
    );

    return (
        <SolutionPage
            action={<ProfileMenu />}
            breadcrumb={breadcrumb}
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
                    <Snippet code={logs.join('\n')} showLineNumbers />
                </Box>
            ) : (
                <Text tone="muted">No pod logs are available for this deployment.</Text>
            )}
        </Stack>
    );
}

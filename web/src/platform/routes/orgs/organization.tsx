import { Dashboard, DashboardLoading } from '@xlonglink/core/layouts';
import { Badge, Button, Empty, Heading, Link, Stack, Tile } from '@xlonglink/core/ui';
import { Plus } from 'lucide-react';

import { ApiBoundary } from '@/components/api';
import { useSelection } from '@/lib/hooks/use-selection';
import { type OrganizationContext, useOrganization } from '@/platform/hooks/use-organization';
import { type Solution, useOrganizationSolutions } from '@/platform/hooks/use-organization-solutions';
import * as permissions from '@/platform/permissions';
import CreateSolution from '@/platform/routes/orgs/dialogs/create-solution';

interface SolutionListProps {
    organizationId: string;
    solutions: Solution[];
    openCreate?: () => void;
}

function SolutionList({ organizationId, solutions, openCreate }: SolutionListProps) {
    return (
        <Stack as="ul" aria-label="Solutions" direction="horizontal" wrap="wrap" align="start" gap={7}>
            {solutions.map((solution) => (
                <li key={solution.id}>
                    <Tile
                        href={`/orgs/${organizationId}/solutions/${solution.id}`}
                        icon="boxes"
                        label={solution.name}
                        title={(solution.description ?? '') || undefined}
                    >
                        {solution.status !== 'running' && (
                            <Badge variant={solution.status === 'creating' ? 'secondary' : 'destructive'}>
                                {solution.status === 'creating' ? 'Creating' : 'Failed'}
                            </Badge>
                        )}
                    </Tile>
                </li>
            ))}
            {openCreate && (
                <li>
                    <Tile icon="plus" aria-label="New Solution" variant="outline" onClick={openCreate} />
                </li>
            )}
        </Stack>
    );
}

function OrganizationContent({
    activeTag,
    solutions,
    organizationId,
    openCreate
}: SolutionListProps & Pick<OrganizationContext, 'activeTag'>) {
    const onboarding = solutions.length === 0;
    if (!activeTag) {
        return (
            <Empty
                title={onboarding ? <h1>No tabs configured</h1> : 'No tabs configured'}
                description={
                    openCreate
                        ? 'Add tabs in organization settings under General.'
                        : 'Ask an organization maintainer to add a tab.'
                }
            >
                {openCreate && !onboarding && <Button onClick={openCreate}>New Solution</Button>}
            </Empty>
        );
    }
    if (onboarding) {
        return (
            <Empty
                icon="boxes"
                title={<h1>Your Solutions</h1>}
                description={
                    openCreate
                        ? 'Create your first solution to get started.'
                        : 'No solutions have been created in this organization yet.'
                }
            >
                <Link variant="outline" href="/docs/" isExternalLink>
                    Read the docs
                </Link>
                {openCreate && (
                    <Button onClick={openCreate}>
                        <Plus size="1rem" aria-hidden="true" />
                        Create solution
                    </Button>
                )}
            </Empty>
        );
    }
    const visible =
        activeTag.kind === 'all'
            ? solutions
            : solutions.filter((solution) => solution.tag_ids?.includes(activeTag.id) === true);
    return <SolutionList organizationId={organizationId} solutions={visible} openCreate={openCreate} />;
}

/** Lists the organization's solutions for the selected category. */
export default function Organization() {
    const { membership, dashboard } = useOrganization();
    return (
        <Dashboard {...dashboard} loading={!membership && 'Loading organization'}>
            <Stack fill container={1056} gap={8} padding={2}>
                <ApiBoundary fallback={<DashboardLoading label="Loading organization" />}>
                    {membership && <OrganizationSolutions membership={membership} />}
                </ApiBoundary>
            </Stack>
        </Dashboard>
    );
}

export function OrganizationSolutions({ membership }: { membership: OrganizationContext }) {
    const { organization, activeTag, role } = membership;
    const [solutions, invalidateSolutions] = useOrganizationSolutions(organization.id);
    const [creation, setCreation, closeCreation] = useSelection<symbol>();

    function openCreate() {
        setCreation((current) => current ?? Symbol('create-solution'));
    }

    const content = (
        <OrganizationContent
            organizationId={organization.id}
            activeTag={activeTag}
            solutions={solutions}
            openCreate={permissions.canMaintain(role) ? openCreate : undefined}
        />
    );
    return (
        <>
            <title>Organization Solutions | LongLink</title>
            {solutions.length === 0 ? (
                <Stack fill align="center" justify="center">
                    {content}
                </Stack>
            ) : (
                <Stack gap={9}>
                    <Heading level={1} size={2}>
                        {activeTag?.name ?? 'Solutions'}
                    </Heading>
                    {content}
                </Stack>
            )}
            {creation && (
                <CreateSolution
                    organizationId={organization.id}
                    onSaved={invalidateSolutions}
                    onClose={closeCreation}
                />
            )}
        </>
    );
}

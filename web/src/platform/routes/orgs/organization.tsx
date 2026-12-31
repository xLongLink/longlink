import { DashboardLoading } from '@xlonglink/core/layouts';
import { Button, Empty, Heading, Link, Stack, Tile } from '@xlonglink/core/ui';
import { Plus } from 'lucide-react';
import { Link as RouterLink, useOutletContext } from 'react-router';

import { useDialog } from '@/lib/hooks/use-selection';
import { StatusBadge } from '@/platform/components/status-badge';
import { type Solution, useOrganizationSolutions } from '@/platform/hooks/use-organization-solutions';
import type { OrganizationContext } from '@/platform/layouts/organization-access';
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
                        href={`/editor/orgs/${organizationId}/solutions/${solution.id}`}
                        icon="boxes"
                        label={solution.name}
                        title={(solution.description ?? '') || undefined}
                    >
                        <StatusBadge status={solution.status} />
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
    const { organization, tags, activeTag, role } = useOutletContext<OrganizationContext>();
    const [solutions, invalidateSolutions] = useOrganizationSolutions(organization.id);
    const creation = useDialog();

    if (!tags) return <DashboardLoading label="Loading organization" />;

    const content = (
        <OrganizationContent
            organizationId={organization.id}
            activeTag={activeTag}
            solutions={solutions}
            openCreate={permissions.canMaintain(role) ? creation.open : undefined}
        />
    );
    return (
        <>
            <title>Organization Solutions | LongLink</title>
            {tags.length > 1 && (
                <nav aria-label="Section navigation" className="mb-5 flex flex-wrap gap-4">
                    {tags.map((tag, index) => (
                        <RouterLink
                            key={tag.id}
                            className="border-b-2 border-transparent py-1 aria-[current=page]:border-primary"
                            aria-current={tag === activeTag ? 'page' : undefined}
                            to={index ? `?tag=${tag.id}` : '?'}
                        >
                            {tag.name}
                        </RouterLink>
                    ))}
                </nav>
            )}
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
            {creation.isOpen && (
                <CreateSolution
                    organizationId={organization.id}
                    onSaved={invalidateSolutions}
                    onClose={creation.close}
                />
            )}
        </>
    );
}

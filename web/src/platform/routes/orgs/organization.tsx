import { Plus } from 'lucide-react';
import { useOutletContext } from 'react-router';
import * as permissions from '@/platform/permissions';
import { useSelection } from '@/lib/hooks/use-selection';
import type { OrganizationContext } from '@/platform/layouts/organization';
import CreateSolution from '@/platform/routes/orgs/dialogs/create-solution';
import { useOrganizationSolutions } from '@/platform/hooks/use-organization-solutions';
import { Box, Link, Tile, Stack, Badge, Empty, Button, Heading } from '@xlonglink/core/ui';

function useSolutionList() {
    const membership = useOutletContext<OrganizationContext>();
    const [solutions, invalidateSolutions] = useOrganizationSolutions(membership.organization.id);
    const [creation, setCreation, closeCreation] = useSelection<symbol>();
    const { organization, activeTag, role } = membership;
    const canMaintain = permissions.canMaintain(role);
    const onboarding = solutions.length === 0;
    const categoryName = activeTag?.name ?? 'Solutions';

    function openCreate() {
        setCreation((current) => current ?? Symbol('create-solution'));
    }
    return {
        organization,
        activeTag,
        solutions,
        onboarding,
        canMaintain,
        categoryName,
        openCreate,
        creation,
        invalidateSolutions,
        closeCreation
    };
}

type List = ReturnType<typeof useSolutionList>;

function SolutionList({ state, tag }: { state: List; tag: NonNullable<List['activeTag']> }) {
    const { organization, solutions, canMaintain, openCreate } = state;
    const visibleSolutions =
        tag.kind === 'all' ? solutions : solutions.filter((solution) => solution.tag_ids?.includes(tag.id) === true);

    return (
        <Stack as="ul" aria-label="Solutions" direction="horizontal" wrap="wrap" align="start" gap={7}>
            {visibleSolutions.map((solution) => (
                <li key={solution.id}>
                    <Tile
                        href={`/orgs/${organization.id}/solutions/${solution.id}`}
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
            {canMaintain && (
                <li>
                    <Tile icon="plus" aria-label="New Solution" variant="outline" onClick={openCreate} />
                </li>
            )}
        </Stack>
    );
}

function OrganizationContent({ state }: { state: List }) {
    const { activeTag, canMaintain, onboarding, openCreate } = state;
    if (!activeTag) {
        return (
            <Empty
                title={onboarding ? <h1>No tabs configured</h1> : 'No tabs configured'}
                description={
                    canMaintain
                        ? 'Add tabs in organization settings under General.'
                        : 'Ask an organization maintainer to add a tab.'
                }
            >
                {canMaintain && !onboarding && <Button onClick={openCreate}>New Solution</Button>}
            </Empty>
        );
    }
    if (onboarding) {
        return (
            <Empty
                icon="boxes"
                title={<h1>Your Solutions</h1>}
                description={
                    canMaintain
                        ? 'Create your first solution to get started.'
                        : 'No solutions have been created in this organization yet.'
                }
            >
                <Link variant="outline" href="/docs/" isExternalLink>
                    Read the docs
                </Link>
                {canMaintain && (
                    <Button onClick={openCreate}>
                        <Plus size="1rem" aria-hidden="true" />
                        Create solution
                    </Button>
                )}
            </Empty>
        );
    }
    return <SolutionList state={state} tag={activeTag} />;
}

/** Lists an organization's Solutions; the layout owns organization-scoped state resets. */
export default function Organization() {
    const state = useSolutionList();
    const { organization, onboarding, categoryName, creation, invalidateSolutions, closeCreation } = state;
    const content = <OrganizationContent state={state} />;
    return (
        <>
            <title>Organization Solutions | LongLink</title>
            {onboarding ? (
                <Box minHeight="var(--page-content-height)" align="center" justify="center">
                    {content}
                </Box>
            ) : (
                <Stack gap={9}>
                    <Heading level={1} size={2}>
                        {categoryName}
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

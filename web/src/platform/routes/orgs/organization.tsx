import { Boxes, Plus } from 'lucide-react';
import { Link } from '@/components/ui/link';
import * as permissions from '@/platform/permissions';
import { useSelection } from '@/lib/hooks/use-selection';
import { Link as RouterLink, useOutletContext } from 'react-router';
import type { OrganizationContext } from '@/platform/layouts/organization';
import CreateSolution from '@/platform/routes/orgs/dialogs/create-solution';
import { Box, Stack, Badge, Empty, Button, Heading } from '@xlonglink/core/ui';
import { useOrganizationSolutions } from '@/platform/hooks/use-organization-solutions';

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
        <ul aria-label="Solutions" className="flex flex-wrap items-start gap-x-10.5 gap-y-7">
            {visibleSolutions.map((solution) => (
                <li key={solution.id} className="w-24">
                    <RouterLink
                        to={`/orgs/${organization.id}/solutions/${solution.id}`}
                        className="group flex flex-col items-center gap-2 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-card"
                        title={(solution.description ?? '') || undefined}
                    >
                        <span className="flex size-24 items-center justify-center rounded-xl border border-border bg-muted text-foreground transition-colors group-hover:bg-accent group-hover:text-accent-foreground">
                            <Boxes size="2.5rem" strokeWidth={1.5} aria-hidden="true" />
                        </span>
                        <span className="w-full text-center text-lg leading-6 wrap-break-word">{solution.name}</span>
                        {solution.status !== 'running' && (
                            <Badge variant={solution.status === 'creating' ? 'secondary' : 'destructive'}>
                                {solution.status === 'creating' ? 'Creating' : 'Failed'}
                            </Badge>
                        )}
                    </RouterLink>
                </li>
            ))}
            {canMaintain && (
                <li>
                    <button
                        type="button"
                        onClick={openCreate}
                        aria-label="New Solution"
                        className="flex size-24 cursor-pointer items-center justify-center rounded-xl border border-dashed border-border text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-card"
                    >
                        <Plus size="1.75rem" aria-hidden="true" />
                    </button>
                </li>
            )}
        </ul>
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

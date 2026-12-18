import { Stack } from '@xlonglink/core/layout/stack';
import * as permissions from '@/platform/permissions';
import { useSelection } from '@/lib/hooks/use-selection';
import { Link } from '@xlonglink/core/views/action/link';
import { Boxes, ExternalLink, Plus } from 'lucide-react';
import { Badge } from '@xlonglink/core/views/display/badge';
import { Empty } from '@xlonglink/core/views/display/empty';
import { Button } from '@xlonglink/core/views/action/button';
import { Heading } from '@xlonglink/core/views/display/heading';
import { Link as RouterLink, useOutletContext } from 'react-router';
import type { OrganizationContext } from '@/platform/layouts/organization';
import CreateSolution from '@/platform/routes/orgs/dialogs/create-solution';
import { useOrganizationSolutions } from '@/platform/hooks/use-organization-solutions';

/** Lists an organization's Solutions; the layout owns organization-scoped state resets. */
export default function Organization() {
    const membership = useOutletContext<OrganizationContext>();
    const [solutions, invalidateSolutions] = useOrganizationSolutions(membership.organization.id);
    const [creation, setCreation, closeCreation] = useSelection<{ kind: 'create' }>();
    const { organization, tags, activeTag, role } = membership;
    const canMaintain = permissions.canMaintain(role);
    const onboarding = solutions.length === 0;
    const categoryName = activeTag?.name ?? 'Solutions';

    const visibleSolutions =
        activeTag?.kind === 'all'
            ? solutions
            : solutions.filter((solution) => activeTag && solution.tag_ids?.includes(activeTag.id));

    function openCreate() {
        setCreation((current) => current ?? { kind: 'create' });
    }

    return (
        <>
            <title>Organization Solutions | LongLink</title>
            <Stack
                gap={6}
                justify={onboarding ? 'center' : undefined}
                className={onboarding ? 'min-h-(--page-content-height)' : undefined}
            >
                {solutions.length > 0 ? (
                    <Heading level={1} size={2}>
                        {categoryName}
                    </Heading>
                ) : null}
                {tags.length === 0 ? (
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
                ) : onboarding ? (
                    <Empty
                        title={
                            <>
                                <img
                                    src="/images/solution.png"
                                    alt=""
                                    width={272}
                                    height={279}
                                    className="mx-auto mb-5 w-28 invert dark:invert-0"
                                />
                                <Heading level={1} size={4}>
                                    Your Solutions
                                </Heading>
                            </>
                        }
                        description={
                            canMaintain
                                ? 'Create your first solution to get started.'
                                : 'No solutions have been created in this organization yet.'
                        }
                    >
                        <Link variant="outline" href="/docs/" target="_blank">
                            Read the docs
                            <ExternalLink className="size-4" aria-hidden="true" />
                        </Link>
                        {canMaintain && (
                            <Button onClick={openCreate}>
                                <Plus className="size-4" aria-hidden="true" />
                                Create solution
                            </Button>
                        )}
                    </Empty>
                ) : (
                    <div className="flex flex-col gap-6">
                        <ul
                            aria-label="Solutions"
                            className="grid grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] justify-items-center gap-6"
                        >
                            {visibleSolutions.map((solution) => (
                                <li key={solution.id} className="w-24">
                                    <RouterLink
                                        to={`/orgs/${organization.id}/solutions/${solution.id}`}
                                        className="group flex flex-col items-center gap-2 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-card"
                                        title={solution.description || undefined}
                                    >
                                        <span className="flex size-24 items-center justify-center rounded-xl border border-border bg-muted text-foreground transition-colors group-hover:bg-accent group-hover:text-accent-foreground">
                                            <Boxes className="size-10" strokeWidth={1.5} aria-hidden="true" />
                                        </span>
                                        <span className="w-full text-center text-lg leading-6 wrap-break-word">
                                            {solution.name}
                                        </span>
                                        {solution.status !== 'running' && (
                                            <Badge
                                                variant={solution.status === 'creating' ? 'secondary' : 'destructive'}
                                            >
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
                                        <Plus className="size-7" aria-hidden="true" />
                                    </button>
                                </li>
                            )}
                        </ul>
                    </div>
                )}
            </Stack>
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

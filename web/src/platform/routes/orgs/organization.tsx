import * as permissions from '@/platform/permissions';
import { Link } from '@/components/longlink/action/link';
import { useSelection } from '@/lib/hooks/use-selection';
import { Boxes, ExternalLink, Plus } from 'lucide-react';
import { Stack } from '@/components/longlink/layout/stack';
import { Badge } from '@/components/longlink/display/badge';
import { Empty } from '@/components/longlink/display/empty';
import { Button } from '@/components/longlink/action/button';
import { Heading } from '@/components/longlink/display/heading';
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

    async function onSuccess() {
        await invalidateSolutions();
        closeCreation();
    }

    return (
        <>
            <title>Organization Solutions | LongLink</title>
            <Stack
                gap={9}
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
                        icon="boxes"
                        title={<h1>Your Solutions</h1>}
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
                        {visibleSolutions.length === 0 && (
                            <p className="text-sm text-muted-foreground" role="status">
                                No solutions in this tab
                            </p>
                        )}
                        <ul aria-label="Solutions" className="flex flex-wrap items-start gap-x-10.5 gap-y-7">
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
                <CreateSolution organizationId={organization.id} onSuccess={onSuccess} onClose={closeCreation} />
            )}
        </>
    );
}

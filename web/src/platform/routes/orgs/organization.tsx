import { DashboardLoading } from '@xlonglink/core/layouts';
import { Button, Empty, Heading, Stack } from '@xlonglink/core/ui';
import { Link, useOutletContext } from 'react-router';

import { useDialog } from '@/lib/hooks/use-selection';
import { StatusBadge } from '@/platform/components/status-badge';
import { useOrganizationSolutions } from '@/platform/hooks/use-organization-solutions';
import type { OrganizationContext } from '@/platform/layouts/organization-access';
import * as permissions from '@/platform/permissions';
import CreateSolution from '@/platform/routes/orgs/dialogs/create-solution';

export default function Organization() {
    const { organization, tags, activeTag, role } = useOutletContext<OrganizationContext>();
    const [solutions, invalidateSolutions] = useOrganizationSolutions(organization.id);
    const creation = useDialog();
    if (!tags) return <DashboardLoading label="Loading organization" />;

    const visible =
        activeTag?.kind === 'all'
            ? solutions
            : solutions.filter((solution) => activeTag && solution.tag_ids?.includes(activeTag.id));
    const canCreate = permissions.canMaintain(role);
    return (
        <Stack gap={4}>
            <title>Organization Solutions | LongLink</title>
            <Stack direction="horizontal" align="center" justify="between" wrap="wrap">
                <Heading level={1}>Solutions</Heading>
                {canCreate && (
                    <Button size="sm" onClick={creation.open}>
                        New Solution
                    </Button>
                )}
            </Stack>
            <div className="flex flex-wrap items-start gap-4 border-t pt-3">
                {tags.length > 1 && (
                    <nav aria-label="Section navigation" className="grid w-48 max-w-full">
                        {tags.map((tag, index) => (
                            <Link
                                key={tag.id}
                                className="flex min-w-0 items-center gap-2 px-2 py-1 hover:bg-muted aria-[current=page]:bg-(--row-selected)"
                                aria-current={tag === activeTag ? 'page' : undefined}
                                to={index ? `?tag=${tag.id}` : '?'}
                            >
                                <i
                                    aria-hidden
                                    className={`codicon codicon-${tag === activeTag ? 'folder-opened' : 'folder'}`}
                                />
                                <span className="truncate">{tag.name}</span>
                            </Link>
                        ))}
                    </nav>
                )}
                <div className="min-w-0 flex-[1_1_20rem]">
                    {visible.length ? (
                        <ul aria-label="Solutions">
                            {visible.map((solution) => (
                                <li key={solution.id}>
                                    <Link
                                        to={`/editor/orgs/${organization.id}/solutions/${solution.id}`}
                                        title={solution.description || solution.name}
                                        className="flex items-center gap-2 px-2 py-1 hover:bg-muted"
                                    >
                                        <i aria-hidden className="codicon codicon-extensions" />
                                        <span className="min-w-0 flex-1 truncate">{solution.name}</span>
                                        <StatusBadge status={solution.status} />
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <Empty
                            title={
                                !activeTag
                                    ? 'No tabs configured'
                                    : solutions.length
                                      ? 'No solutions in this category.'
                                      : 'No solutions yet.'
                            }
                        >
                            {!activeTag && canCreate && <Link to="settings#general">Configure tabs</Link>}
                        </Empty>
                    )}
                </div>
            </div>
            {creation.isOpen && canCreate && (
                <CreateSolution
                    organizationId={organization.id}
                    onSaved={invalidateSolutions}
                    onClose={creation.close}
                />
            )}
        </Stack>
    );
}

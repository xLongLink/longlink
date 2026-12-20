import { api } from '@/lib/api';
import { Link } from '@/components/ui/link';
import { useConfirm } from '@xlonglink/core/hooks';
import * as permissions from '@/platform/permissions';
import { useSelection } from '@/lib/hooks/use-selection';
import { SolutionVisibility } from './solution-visibility';
import type { OrganizationContext } from '@/platform/layouts/organization';
import CreateSolution from '@/platform/routes/orgs/dialogs/create-solution';
import { SolutionTags } from '@/platform/routes/orgs/dialogs/solution-tags';
import DeploymentReview from '@/platform/routes/orgs/dialogs/deployment-review';
import { SolutionLogsDialog } from '@/platform/routes/orgs/dialogs/solution-logs';
import { useOrganizationSolutions } from '@/platform/hooks/use-organization-solutions';
import { SolutionPermissionsDialog } from '@/platform/routes/orgs/dialogs/solution-permissions';
import {
    Icon,
    Text,
    Empty,
    Stack,
    Table,
    Button,
    Heading,
    Dropdown,
    TableRow,
    Separator,
    TableBody,
    TableCell,
    type DropdownItem
} from '@xlonglink/core/ui';

type Solution = ReturnType<typeof useOrganizationSolutions>[0][number];

type SolutionAction =
    | { kind: 'create' }
    | { kind: 'tags'; solution: Pick<Solution, 'id' | 'name' | 'tag_ids'> }
    | { kind: 'update'; item: { id: string; name: string } }
    | { kind: 'logs'; id: string }
    | { kind: 'permissions'; id: string };

/** Owns settings actions and their dialogs while the settings section is active. */
export default function SolutionSettings({ membership }: { membership: OrganizationContext }) {
    const confirm = useConfirm();
    const { organization, tags, role } = membership;
    const [solutions, invalidateSolutions] = useOrganizationSolutions(organization.id);
    const canMaintain = permissions.canMaintain(role);
    const canAdminister = permissions.canAdminister(role);

    const [selected, setSelected, closeSelected] = useSelection<SolutionAction>();
    const base = `/api/v1/organizations/${organization.id}`;

    function openCreate() {
        setSelected((current) => (current?.kind === 'create' ? current : { kind: 'create' }));
    }

    function actions(solution: Solution) {
        const { id, name } = solution;
        const items: DropdownItem[] = [];
        if (canAdminister) {
            items.push({
                label: 'Permissions',
                icon: 'shield',
                onClick: () => setSelected({ kind: 'permissions', id })
            });
        }
        items.push({ label: 'Tags', icon: 'tags', onClick: () => setSelected({ kind: 'tags', solution }) });
        if (solution.desired_revision_id && !solution.deployment_pending && solution.status !== 'creating') {
            items.push({
                label: 'Update',
                icon: 'refresh-cw',
                onClick: () =>
                    setSelected((current) =>
                        current?.kind === 'update' ? current : { kind: 'update', item: { id, name } }
                    )
            });
        }
        items.push(
            { label: 'Logs', icon: 'logs', onClick: () => setSelected({ kind: 'logs', id }) },
            {
                label: 'Delete',
                icon: 'trash',
                onClick: () =>
                    confirm({
                        title: 'Delete solution',
                        description: `Delete solution ${name}?`,
                        actionLabel: 'Delete',
                        actionVariant: 'destructive',
                        onAction: async () => {
                            await api.delete(`/api/v1/solutions/${id}`);
                            await invalidateSolutions();
                        }
                    })
            }
        );
        return items;
    }

    return (
        <>
            <Stack gap={0}>
                <Stack gap={4}>
                    <Stack gap={2} direction="horizontal" justify="between" align="center" wrap="wrap">
                        <Heading level={2}>Solutions</Heading>
                        {canMaintain && (
                            <Button size="sm" onClick={openCreate}>
                                New Solution
                            </Button>
                        )}
                    </Stack>
                    <Separator />
                </Stack>
                <Table wrap>
                    <TableBody>
                        {solutions.map((row) => (
                            <TableRow key={row.id}>
                                <TableCell>
                                    <Stack gap={0} align="start">
                                        <Link href={`/orgs/${organization.id}/solutions/${row.id}`}>{row.name}</Link>
                                        {row.description && (
                                            <Text size="xs" tone="muted">
                                                {row.description}
                                            </Text>
                                        )}
                                    </Stack>
                                </TableCell>
                                <TableCell align="end">{row.deployed_version || '—'}</TableCell>
                                <TableCell align="end">
                                    {canMaintain ? (
                                        <SolutionVisibility solution={row} invalidate={invalidateSolutions} />
                                    ) : (
                                        <Text size="sm">{row.public ? 'Public' : 'Private'}</Text>
                                    )}
                                </TableCell>
                                {canMaintain && (
                                    <TableCell align="end">
                                        <Dropdown
                                            align="end"
                                            trigger={
                                                <Button
                                                    variant="ghost"
                                                    size="icon-sm"
                                                    aria-label={`Actions for ${row.name}`}
                                                >
                                                    <Icon icon="ellipsis" size="sm" />
                                                </Button>
                                            }
                                            items={actions(row)}
                                        />
                                    </TableCell>
                                )}
                            </TableRow>
                        ))}
                        {solutions.length === 0 && (
                            <TableRow>
                                <TableCell colSpan={canMaintain ? 4 : 3} align="center">
                                    <Empty title="No data" />
                                </TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                </Table>
            </Stack>
            {selected?.kind === 'create' && (
                <CreateSolution
                    organizationId={organization.id}
                    onSaved={invalidateSolutions}
                    onClose={closeSelected}
                />
            )}
            {selected?.kind === 'permissions' && (
                <SolutionPermissionsDialog
                    solutionId={selected.id}
                    organizationId={organization.id}
                    onClose={closeSelected}
                />
            )}
            {selected?.kind === 'tags' && (
                <SolutionTags
                    key={selected.solution.id}
                    base={base}
                    tags={tags}
                    solution={selected.solution}
                    onSaved={invalidateSolutions}
                    onClose={closeSelected}
                />
            )}
            {selected?.kind === 'update' && (
                <DeploymentReview
                    key={selected.item.id}
                    item={selected.item}
                    onSaved={invalidateSolutions}
                    onClose={closeSelected}
                />
            )}
            {selected?.kind === 'logs' && <SolutionLogsDialog solutionId={selected.id} onClose={closeSelected} />}
        </>
    );
}

import { useConfirm } from '@xlonglink/core/hooks';
import {
    Button,
    Dropdown,
    type DropdownItem,
    Empty,
    Heading,
    Icon,
    Link,
    Separator,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableRow,
    Text
} from '@xlonglink/core/ui';

import { api } from '@/lib/api';
import { useSelection } from '@/lib/hooks/use-selection';
import { isDeploying, type Solution, useOrganizationSolutions } from '@/platform/hooks/use-organization-solutions';
import type { OrganizationContext } from '@/platform/layouts/organization';
import * as permissions from '@/platform/permissions';
import CreateSolution from '@/platform/routes/orgs/dialogs/create-solution';
import DeploymentReview, { type DeploymentSolution } from '@/platform/routes/orgs/dialogs/deployment-review';
import { SolutionLogsDialog } from '@/platform/routes/orgs/dialogs/solution-logs';
import { SolutionPermissionsDialog } from '@/platform/routes/orgs/dialogs/solution-permissions';
import { SolutionTags, type TagSolution } from '@/platform/routes/orgs/dialogs/solution-tags';

import { SolutionVisibility } from './solution-visibility';

type SolutionAction =
    | { kind: 'create' }
    | { kind: 'tags'; solution: TagSolution }
    | { kind: 'update'; item: DeploymentSolution }
    | { kind: 'logs'; id: string }
    | { kind: 'permissions'; id: string };

function useSolutionActions(
    role: OrganizationContext['role'],
    setSelected: ReturnType<typeof useSelection<SolutionAction>>[1],
    invalidateSolutions: () => Promise<void>
) {
    const confirm = useConfirm();
    const canAdminister = permissions.canAdminister(role);

    return (solution: Solution) => {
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
        if (Boolean(solution.desired_revision_id) && !isDeploying(solution)) {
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
    };
}

interface SolutionRowsProps {
    solutions: Solution[];
    organizationId: string;
    invalidateSolutions: () => Promise<void>;
    actions?: (solution: Solution) => DropdownItem[];
}

function SolutionRows({ solutions, actions, organizationId, invalidateSolutions }: SolutionRowsProps) {
    if (solutions.length === 0) {
        return (
            <TableRow>
                <TableCell colSpan={actions ? 4 : 3} align="center">
                    <Empty title="No data" />
                </TableCell>
            </TableRow>
        );
    }
    return solutions.map((row) => (
        <TableRow key={row.id}>
            <TableCell>
                <Stack gap={0} align="start">
                    <Link href={`/orgs/${organizationId}/solutions/${row.id}`}>{row.name}</Link>
                    {Boolean(row.description) && (
                        <Text size="xs" tone="muted">
                            {row.description}
                        </Text>
                    )}
                </Stack>
            </TableCell>
            <TableCell align="end">{(row.deployed_version ?? '') || '—'}</TableCell>
            <TableCell align="end">
                {actions ? (
                    <SolutionVisibility solution={row} invalidate={invalidateSolutions} />
                ) : (
                    <Text size="sm">{row.public ? 'Public' : 'Private'}</Text>
                )}
            </TableCell>
            {actions && (
                <TableCell align="end">
                    <Dropdown
                        align="end"
                        trigger={
                            <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${row.name}`}>
                                <Icon icon="ellipsis" size="sm" />
                            </Button>
                        }
                        items={actions(row)}
                    />
                </TableCell>
            )}
        </TableRow>
    ));
}

interface SolutionDialogProps {
    selected: SolutionAction;
    organizationId: string;
    tags: OrganizationContext['tags'];
    onSaved: () => Promise<void>;
    onClose: () => void;
}

function SolutionDialog({ selected, organizationId, tags, onSaved, onClose }: SolutionDialogProps) {
    if (selected.kind === 'create') {
        return <CreateSolution organizationId={organizationId} onSaved={onSaved} onClose={onClose} />;
    }
    if (selected.kind === 'permissions') {
        return <SolutionPermissionsDialog solutionId={selected.id} organizationId={organizationId} onClose={onClose} />;
    }
    if (selected.kind === 'tags') {
        return (
            <SolutionTags
                key={selected.solution.id}
                base={`/api/v1/organizations/${organizationId}`}
                tags={tags}
                solution={selected.solution}
                onSaved={onSaved}
                onClose={onClose}
            />
        );
    }
    if (selected.kind === 'update') {
        return <DeploymentReview key={selected.item.id} item={selected.item} onSaved={onSaved} onClose={onClose} />;
    }
    return <SolutionLogsDialog solutionId={selected.id} onClose={onClose} />;
}

/** Owns settings actions and their dialogs while the settings section is active. */
export default function SolutionSettings({ membership }: { membership: OrganizationContext }) {
    const { organization, role, tags } = membership;
    const [solutions, invalidateSolutions] = useOrganizationSolutions(organization.id);
    const [selected, setSelected, closeSelected] = useSelection<SolutionAction>();
    const canMaintain = permissions.canMaintain(role);
    const actions = useSolutionActions(role, setSelected, invalidateSolutions);

    function openCreate() {
        setSelected((current) => (current?.kind === 'create' ? current : { kind: 'create' }));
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
                        <SolutionRows
                            solutions={solutions}
                            organizationId={organization.id}
                            invalidateSolutions={invalidateSolutions}
                            actions={canMaintain ? actions : undefined}
                        />
                    </TableBody>
                </Table>
            </Stack>
            {selected && (
                <SolutionDialog
                    selected={selected}
                    organizationId={organization.id}
                    tags={tags}
                    onSaved={invalidateSolutions}
                    onClose={closeSelected}
                />
            )}
        </>
    );
}

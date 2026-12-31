import { useConfirm } from '@xlonglink/core/hooks';
import {
    Button,
    Dropdown,
    type DropdownItem,
    Icon,
    Link,
    SettingsTable,
    Stack,
    TableCell,
    TableRow,
    Text
} from '@xlonglink/core/ui';

import { api } from '@/lib/api';
import { useDialog, useSelection } from '@/lib/hooks/use-selection';
import { isDeploying, type Solution, useOrganizationSolutions } from '@/platform/hooks/use-organization-solutions';
import type { OrganizationContext } from '@/platform/layouts/organization-access';
import * as permissions from '@/platform/permissions';
import CreateSolution from '@/platform/routes/orgs/dialogs/create-solution';
import DeploymentReview from '@/platform/routes/orgs/dialogs/deployment-review';
import { SolutionLogsDialog } from '@/platform/routes/orgs/dialogs/solution-logs';
import { SolutionPermissionsDialog } from '@/platform/routes/orgs/dialogs/solution-permissions';
import { SolutionTags } from '@/platform/routes/orgs/dialogs/solution-tags';

import { SolutionVisibility } from './solution-visibility';

interface SolutionRowProps {
    row: Solution;
    membership: OrganizationContext;
    invalidate: () => Promise<void>;
}

type SolutionAction = 'permissions' | 'tags' | 'update' | 'logs';

function SolutionActions({ row, membership, invalidate }: SolutionRowProps) {
    const confirm = useConfirm();
    const [action, select, close] = useSelection<{ kind: SolutionAction }>();
    const { id, name } = row;
    const { organization, role, tags } = membership;

    function open(kind: SolutionAction) {
        select((current) => current ?? { kind });
    }

    function deleteSolution() {
        confirm({
            title: 'Delete solution',
            description: `Delete solution ${name}?`,
            actionLabel: 'Delete',
            actionVariant: 'destructive',
            onAction: async () => {
                await api.delete(`/api/v1/solutions/${id}`);
                await invalidate();
            }
        });
    }

    const items: DropdownItem[] = [];
    if (permissions.canAdminister(role)) {
        items.push({ label: 'Permissions', icon: 'shield', onClick: () => open('permissions') });
    }
    items.push({ label: 'Tags', icon: 'tags', disabled: !tags, onClick: () => open('tags') });
    if (row.desired_revision_id && !isDeploying(row)) {
        items.push({ label: 'Update', icon: 'refresh-cw', onClick: () => open('update') });
    }
    items.push(
        { label: 'Logs', icon: 'logs', onClick: () => open('logs') },
        { label: 'Delete', icon: 'trash', onClick: deleteSolution }
    );

    return (
        <>
            <Dropdown
                align="end"
                trigger={
                    <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${name}`}>
                        <Icon icon="ellipsis" size="sm" />
                    </Button>
                }
                items={items}
            />
            {action?.kind === 'permissions' && (
                <SolutionPermissionsDialog solutionId={id} organizationId={organization.id} onClose={close} />
            )}
            {action?.kind === 'tags' && tags && (
                <SolutionTags
                    organizationId={organization.id}
                    tags={tags}
                    solution={row}
                    onSaved={invalidate}
                    onClose={close}
                />
            )}
            {action?.kind === 'update' && <DeploymentReview item={row} onSaved={invalidate} onClose={close} />}
            {action?.kind === 'logs' && <SolutionLogsDialog solutionId={id} onClose={close} />}
        </>
    );
}

function SolutionRow(props: SolutionRowProps) {
    const { row, membership, invalidate } = props;
    const canMaintain = permissions.canMaintain(membership.role);
    return (
        <TableRow>
            <TableCell>
                <Stack gap={0} align="start">
                    <Link href={`/editor/orgs/${membership.organization.id}/solutions/${row.id}`}>{row.name}</Link>
                    {Boolean(row.description) && (
                        <Text size="xs" tone="muted">
                            {row.description}
                        </Text>
                    )}
                </Stack>
            </TableCell>
            <TableCell align="end">{(row.deployed_version ?? '') || '—'}</TableCell>
            <TableCell align="end">
                {canMaintain ? (
                    <SolutionVisibility solution={row} invalidate={invalidate} />
                ) : (
                    <Text size="sm">{row.public ? 'Public' : 'Private'}</Text>
                )}
            </TableCell>
            {canMaintain && (
                <TableCell align="end">
                    <SolutionActions {...props} />
                </TableCell>
            )}
        </TableRow>
    );
}

export default function SolutionSettings({ membership }: { membership: OrganizationContext }) {
    const { organization, role } = membership;
    const [solutions, invalidate] = useOrganizationSolutions(organization.id);
    const creation = useDialog();
    const canMaintain = permissions.canMaintain(role);

    return (
        <>
            <SettingsTable
                title="Solutions"
                columns={canMaintain ? 4 : 3}
                action={
                    canMaintain && (
                        <Button size="sm" onClick={creation.open}>
                            New Solution
                        </Button>
                    )
                }
            >
                {solutions.map((row) => (
                    <SolutionRow key={row.id} row={row} membership={membership} invalidate={invalidate} />
                ))}
            </SettingsTable>
            {creation.isOpen && (
                <CreateSolution organizationId={organization.id} onSaved={invalidate} onClose={creation.close} />
            )}
        </>
    );
}

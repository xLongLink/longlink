import { useQueryClient } from '@tanstack/react-query';
import { Avatar, Button, Dropdown, Icon, Stack, TableCell, TableRow, Text } from '@xlonglink/core/ui';
import { useNavigate } from 'react-router';

import { api } from '@/lib/api';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useApi } from '@/lib/hooks/use-api';
import { useApiInvalidation } from '@/lib/hooks/use-api-invalidation';
import { useSelection } from '@/lib/hooks/use-selection';
import { MembershipConfirmation } from '@/platform/components/membership-confirmation';
import { SettingsTable } from '@/platform/components/settings-table';
import { useAuthenticatedUser } from '@/platform/hooks/use-user';
import type { OrganizationContext } from '@/platform/layouts/organization';
import * as permissions from '@/platform/permissions';

type Member = ReturnType<typeof schemas.zOrganizationMemberAccessResponse.parse>;
type MemberAction = { kind: 'remove' } | { kind: 'role'; role: permissions.AssignableRole };

function useMemberChange(base: string, invalidateMembers: () => Promise<void>) {
    const user = useAuthenticatedUser();
    const client = useQueryClient();
    const navigate = useNavigate();
    const refreshOrganization = useApiInvalidation(base);
    const refreshMemberships = useApiInvalidation('/api/v1/me/organizations');

    return async (id: string, action: MemberAction) => {
        const self = id === user.id;
        const path = `${base}/members/${id}`;
        if (action.kind === 'remove') {
            await api.delete(path);

            // Leave before clearing revoked access, without refetching an inaccessible member list.
            if (self) {
                await navigate('/user/organizations', { replace: true });
                client.removeQueries({ queryKey: ['api', base], exact: true });
                await refreshMemberships();
                return;
            }
        } else {
            await api.patch(path, { json: { role: action.role } });
        }

        await (self
            ? Promise.all([invalidateMembers(), refreshOrganization(), refreshMemberships()])
            : invalidateMembers());
    };
}

function MemberActions({ row, change }: { row: Member; change: ReturnType<typeof useMemberChange> }) {
    const [action, select, close] = useSelection<MemberAction>();
    const removing = action?.kind === 'remove';
    const { id, name } = row.user;
    return (
        <>
            <Dropdown
                align="end"
                trigger={
                    <Button variant="ghost" size="icon" aria-label={`Actions for ${name}`}>
                        <Icon icon="ellipsis" size="sm" />
                    </Button>
                }
                items={[
                    ...permissions.assignableRoleSchema.options
                        .filter((role) => role !== row.role)
                        .map((role) => ({
                            label: `Set as ${role[0].toUpperCase() + role.slice(1)}`,
                            onClick: () => select({ kind: 'role', role })
                        })),
                    { label: 'Remove member', onClick: () => select({ kind: 'remove' }) }
                ]}
            />
            {action && (
                <MembershipConfirmation
                    destructive={removing}
                    title={removing ? 'Remove member' : 'Change role'}
                    description={
                        removing
                            ? `Remove ${name} from this organization? Access is revoked immediately.`
                            : `Change ${name} to ${action.role}?`
                    }
                    actionLabel={removing ? 'Remove member' : 'Confirm'}
                    onClose={close}
                    onConfirm={async () => {
                        await change(id, action);
                        close();
                    }}
                />
            )}
        </>
    );
}

export default function MembersSection({ base, role }: { base: string; role: OrganizationContext['role'] }) {
    const [members, invalidate] = useApi(`${base}/members`, schemas.zOrganizationMemberAccessResponse.array());
    const change = useMemberChange(base, invalidate);
    const canAdminister = permissions.canAdminister(role);
    return (
        <SettingsTable title="Members" columns={canAdminister ? 2 : 1}>
            {members.map((row) => (
                <TableRow key={row.user.id}>
                    <TableCell>
                        <Stack direction="horizontal" gap={3} align="center">
                            <Avatar name={row.user.name} src={row.user.avatar} />
                            <Stack gap={0} align="start">
                                <Stack direction="horizontal" gap={1} align="center">
                                    <Text>{row.user.name}</Text>
                                    <Text size="xs" tone="muted">
                                        {row.role}
                                    </Text>
                                </Stack>
                                <Text size="xs" tone="muted">
                                    {row.user.email}
                                </Text>
                            </Stack>
                        </Stack>
                    </TableCell>
                    {canAdminister && (
                        <TableCell align="end">
                            {permissions.canManageMember(role, row.role) && <MemberActions row={row} change={change} />}
                        </TableCell>
                    )}
                </TableRow>
            ))}
        </SettingsTable>
    );
}

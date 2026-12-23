import { useQueryClient } from '@tanstack/react-query';
import { Avatar, Button, Dropdown, Icon, Stack, TableCell, TableRow, Text } from '@xlonglink/core/ui';
import { useNavigate } from 'react-router';

import { api } from '@/lib/api';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useApi } from '@/lib/hooks/use-api';
import { useApiInvalidation } from '@/lib/hooks/use-api-invalidation';
import { useSelection } from '@/lib/hooks/use-selection';
import { MembershipConfirmation } from '@/platform/components/membership-confirmation';
import type { OrganizationContext } from '@/platform/hooks/use-organization';
import { useAuthenticatedUser } from '@/platform/hooks/use-user';
import * as permissions from '@/platform/permissions';

import { SettingsTable } from './settings-table';

type MemberAction = { kind: 'remove'; id: string } | { kind: 'role'; id: string; role: permissions.AssignableRole };

function useMembers(base: string) {
    const user = useAuthenticatedUser();
    const client = useQueryClient();
    const navigate = useNavigate();
    const refreshOrganization = useApiInvalidation(base);
    const refreshMemberships = useApiInvalidation('/api/v1/me/organizations');

    const [member, setMember, closeMember] = useSelection<MemberAction>();

    // Load and invalidate members independently of pending invitations.
    const [members, invalidateMembers] = useApi(`${base}/members`, schemas.zOrganizationMemberAccessResponse.array());

    async function leaveOrganization() {
        await navigate('/user/organizations', { replace: true });
        client.removeQueries({ queryKey: ['api', base], exact: true });
        await refreshMemberships();
    }

    async function confirmChange() {
        if (!member) return;
        const self = member.id === user.id;
        if (member.kind === 'remove') {
            await api.delete(`${base}/members/${member.id}`);

            // Leave before clearing revoked access, without refetching an inaccessible member list.
            if (self) return await leaveOrganization();
        } else {
            await api.patch(`${base}/members/${member.id}`, { json: { role: member.role } });
        }

        await (self
            ? Promise.all([invalidateMembers(), refreshOrganization(), refreshMemberships()])
            : invalidateMembers());
        closeMember();
    }

    return { members, member, setMember, closeMember, confirmChange };
}

type Members = ReturnType<typeof useMembers>;
function MemberActions({ row, setMember }: { row: Members['members'][number]; setMember: Members['setMember'] }) {
    return (
        <Dropdown
            align="end"
            trigger={
                <Button variant="ghost" size="icon" aria-label={`Actions for ${row.user.name}`}>
                    <Icon icon="ellipsis" size="sm" />
                </Button>
            }
            items={[
                ...permissions.assignableRoleSchema.options
                    .filter((candidate) => candidate !== row.role)
                    .map((candidate) => ({
                        label: `Set as ${candidate[0].toUpperCase() + candidate.slice(1)}`,
                        onClick: () => setMember({ id: row.user.id, kind: 'role', role: candidate })
                    })),
                { label: 'Remove member', onClick: () => setMember({ id: row.user.id, kind: 'remove' }) }
            ]}
        />
    );
}

type MemberTableProps = Pick<Members, 'members' | 'setMember'> & { role: OrganizationContext['role'] };

function MemberTable({ members, role, setMember }: MemberTableProps) {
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
                            {permissions.canManageMember(role, row.role) && (
                                <MemberActions row={row} setMember={setMember} />
                            )}
                        </TableCell>
                    )}
                </TableRow>
            ))}
        </SettingsTable>
    );
}

/** Owns role-change and seat-removal confirmations only while the members section is active. */
export default function MembersSection({ base, role }: { base: string; role: OrganizationContext['role'] }) {
    const { members, member, setMember, closeMember, confirmChange } = useMembers(base);
    const selectedMember = member ? members.find((row) => row.user.id === member.id) : undefined;
    const removing = member?.kind === 'remove';
    return (
        <>
            <MemberTable members={members} role={role} setMember={setMember} />
            {selectedMember && permissions.canManageMember(role, selectedMember.role) && member && (
                <MembershipConfirmation
                    destructive={removing}
                    title={removing ? 'Remove member' : 'Change role'}
                    description={
                        removing
                            ? `Remove ${selectedMember.user.name} from this organization? Access is revoked immediately.`
                            : `Change ${selectedMember.user.name} to ${member.role}?`
                    }
                    actionLabel={removing ? 'Remove member' : 'Confirm'}
                    onClose={closeMember}
                    onConfirm={confirmChange}
                />
            )}
        </>
    );
}

import { useQueryClient } from '@tanstack/react-query';
import {
    Avatar,
    Button,
    Dropdown,
    Empty,
    Heading,
    Icon,
    Separator,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableRow,
    Text
} from '@xlonglink/core/ui';
import { useNavigate } from 'react-router';

import { api } from '@/lib/api';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useApi } from '@/lib/hooks/use-api';
import { useApiInvalidation } from '@/lib/hooks/use-api-invalidation';
import { useSelection } from '@/lib/hooks/use-selection';
import { MembershipConfirmation } from '@/platform/components/membership-confirmation';
import { useAuthenticatedUser } from '@/platform/hooks/use-user';
import type { OrganizationContext } from '@/platform/layouts/organization';
import * as permissions from '@/platform/permissions';

function useMembers(base: string) {
    const user = useAuthenticatedUser();
    const client = useQueryClient();
    const navigate = useNavigate();
    const refreshOrganization = useApiInvalidation(base);
    const refreshMemberships = useApiInvalidation('/api/v1/me/organizations');

    const [member, setMember, closeMember] = useSelection<{
        id: string;
        action: { kind: 'role'; role: permissions.AssignableRole } | { kind: 'remove' };
    }>();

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
        if (member.action.kind === 'remove') {
            await api.delete(`${base}/members/${member.id}`);

            // Leave before clearing revoked access, without refetching an inaccessible member list.
            if (self) return await leaveOrganization();
        } else {
            await api.patch(`${base}/members/${member.id}`, { json: { role: member.action.role } });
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
                        onClick: () => setMember({ id: row.user.id, action: { kind: 'role', role: candidate } })
                    })),
                { label: 'Remove member', onClick: () => setMember({ id: row.user.id, action: { kind: 'remove' } }) }
            ]}
        />
    );
}

type MemberTableProps = Pick<Members, 'members' | 'setMember'> & { role: OrganizationContext['role'] };

function MemberTable({ members, role, setMember }: MemberTableProps) {
    const canAdminister = permissions.canAdminister(role);
    return (
        <Stack gap={0}>
            <Stack gap={4}>
                <Heading level={2}>Members</Heading>
                <Separator />
            </Stack>
            <Table wrap>
                <TableBody>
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
                    {members.length === 0 && (
                        <TableRow>
                            <TableCell colSpan={canAdminister ? 2 : 1} align="center">
                                <Empty title="No data" />
                            </TableCell>
                        </TableRow>
                    )}
                </TableBody>
            </Table>
        </Stack>
    );
}

/** Owns role-change and seat-removal confirmations only while the members section is active. */
export default function MembersSection({ base, role }: { base: string; role: OrganizationContext['role'] }) {
    const { members, member, setMember, closeMember, confirmChange } = useMembers(base);
    const selectedMember = member ? members.find((row) => row.user.id === member.id) : undefined;
    return (
        <>
            <MemberTable members={members} role={role} setMember={setMember} />
            {selectedMember && permissions.canManageMember(role, selectedMember.role) && member && (
                <MembershipConfirmation
                    destructive={member.action.kind === 'remove'}
                    title={member.action.kind === 'remove' ? 'Remove member' : 'Change role'}
                    description={
                        member.action.kind === 'remove'
                            ? `Remove ${selectedMember.user.name} from this organization? Access is revoked immediately.`
                            : `Change ${selectedMember.user.name} to ${member.action.role}?`
                    }
                    actionLabel={member.action.kind === 'remove' ? 'Remove member' : 'Confirm'}
                    onClose={closeMember}
                    onConfirm={confirmChange}
                />
            )}
        </>
    );
}

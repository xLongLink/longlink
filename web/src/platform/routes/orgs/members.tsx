import { api } from '@/lib/api';
import { useNavigate } from 'react-router';
import { useApi } from '@/lib/hooks/use-api';
import * as permissions from '@/platform/permissions';
import { useQueryClient } from '@tanstack/react-query';
import { useSelection } from '@/lib/hooks/use-selection';
import { useAuthenticatedUser } from '@/platform/hooks/use-user';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import type { OrganizationContext } from '@/platform/layouts/organization';
import { MembershipConfirmation } from '@/platform/components/membership-confirmation';
import {
    Icon,
    Text,
    Empty,
    Stack,
    Table,
    Avatar,
    Button,
    Heading,
    Dropdown,
    TableRow,
    Separator,
    TableBody,
    TableCell
} from '@xlonglink/core/ui';

function useMemberSelection(base: string, role: OrganizationContext['role']) {
    const user = useAuthenticatedUser();
    const client = useQueryClient();
    const navigate = useNavigate();
    const canAdminister = permissions.canAdminister(role);

    const [member, setMember, closeMember] = useSelection<{
        id: string;
        action: { kind: 'role'; role: permissions.AssignableRole } | { kind: 'remove' };
    }>();

    // Load and invalidate members independently of pending invitations.
    const [members, invalidateMembers] = useApi(`${base}/members`, schemas.zOrganizationMemberAccessResponse.array());

    // An open confirmation must respect refreshed caller and target roles as well as its original menu.
    const selectedMember = member ? members.find((row) => row.user.id === member.id) : undefined;

    return {
        user,
        client,
        navigate,
        canAdminister,
        member,
        setMember,
        closeMember,
        members,
        invalidateMembers,
        selectedMember,
        role
    };
}

function useMembers(base: string, role: OrganizationContext['role']) {
    const state = useMemberSelection(base, role);
    const { user, client, navigate, member, closeMember, invalidateMembers } = state;

    async function leaveOrganization() {
        await navigate('/user/organizations', { replace: true });
        client.removeQueries({ queryKey: ['api', base], exact: true });
        await client.invalidateQueries({ queryKey: ['api', '/api/v1/me/organizations'], exact: true });
    }
    async function confirmChange() {
        if (!member) return;
        // Update access on the server before refreshing the member list.
        if (member.action.kind === 'remove') {
            await api.delete(`${base}/members/${member.id}`);

            // Leave before clearing revoked access, without refetching an inaccessible member list.
            if (member.id === user.id) {
                await leaveOrganization();
                return;
            }
        } else {
            await api.patch(`${base}/members/${member.id}`, { json: { role: member.action.role } });
        }

        await refreshAccess(member.action.kind === 'role' && member.id === user.id);
        closeMember();
    }

    async function refreshAccess(roleChanged: boolean) {
        const refreshes = [invalidateMembers()];

        if (roleChanged) {
            refreshes.push(
                client.invalidateQueries({ queryKey: ['api', base], exact: true }),
                client.invalidateQueries({ queryKey: ['api', '/api/v1/me/organizations'], exact: true })
            );
        }

        await Promise.all(refreshes);
    }

    return { ...state, confirmChange };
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

function MemberTable({ members, canAdminister, role, setMember }: Members) {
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
    const state = useMembers(base, role);
    const { member, selectedMember, closeMember, confirmChange } = state;
    return (
        <>
            <MemberTable {...state} />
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

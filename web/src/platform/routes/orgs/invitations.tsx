import { api } from '@/lib/api';
import { useApi } from '@/lib/hooks/use-api';
import * as permissions from '@/platform/permissions';
import { useAction } from '@/platform/hooks/use-action';
import { useSelection } from '@/lib/hooks/use-selection';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import type { OrganizationContext } from '@/platform/layouts/organization';
import { InviteMember } from '@/platform/routes/orgs/dialogs/invite-member';
import {
    Text,
    Empty,
    Stack,
    Table,
    Button,
    Heading,
    TableRow,
    Separator,
    TableBody,
    TableCell
} from '@xlonglink/core/ui';

function useInvitationList({ base, role }: { base: string; role: OrganizationContext['role'] }) {
    const [invitationAttempt, setInvitationAttempt, closeInvitation] = useSelection<symbol>();
    const canMaintain = permissions.canMaintain(role);
    const canInviteAdmin = permissions.canAdminister(role);

    // Load and invalidate invitations independently of member access.
    const [invitations, invalidateInvitations] = useApi(
        `${base}/invitations`,
        schemas.zOrganizationInvitationResponse.array()
    );

    // Serialize revocation until the refreshed list is available.
    const { isPending: revoking, run } = useAction();

    function revokeInvitation(id: string) {
        run(async () => {
            await api.delete(`${base}/invitations/${id}`);
            await invalidateInvitations();
        });
    }

    return {
        invitations,
        revoking,
        revokeInvitation,
        canMaintain,
        canInviteAdmin,
        invitationAttempt,
        setInvitationAttempt,
        closeInvitation,
        invalidateInvitations
    };
}

function InvitationTable({
    invitations,
    revoking,
    revokeInvitation,
    canMaintain
}: ReturnType<typeof useInvitationList>) {
    return (
        <Table wrap>
            <TableBody>
                {invitations.map((row) => (
                    <TableRow key={row.id}>
                        <TableCell>{row.email}</TableCell>
                        <TableCell>
                            <Text size="xs" tone="muted">
                                {row.role}
                            </Text>
                        </TableCell>
                        {canMaintain && (
                            <TableCell align="end">
                                <Button
                                    variant="destructive"
                                    disabled={revoking}
                                    aria-busy={revoking || undefined}
                                    onClick={() => revokeInvitation(row.id)}
                                >
                                    Revoke
                                </Button>
                            </TableCell>
                        )}
                    </TableRow>
                ))}
                {invitations.length === 0 && (
                    <TableRow>
                        <TableCell colSpan={canMaintain ? 3 : 2} align="center">
                            <Empty title="No data" />
                        </TableCell>
                    </TableRow>
                )}
            </TableBody>
        </Table>
    );
}

/** Owns invitation drafts and actions only while their section is active. */
export default function InvitationsSection({ base, role }: { base: string; role: OrganizationContext['role'] }) {
    const state = useInvitationList({ base, role });
    const {
        canMaintain,
        canInviteAdmin,
        invitationAttempt,
        setInvitationAttempt,
        closeInvitation,
        invalidateInvitations
    } = state;
    return (
        <>
            <Stack gap={0}>
                <Stack gap={4}>
                    <Stack gap={2} direction="horizontal" justify="between" align="center" wrap="wrap">
                        <Heading level={2}>Invitations</Heading>
                        {canMaintain && (
                            <Button size="sm" onClick={() => setInvitationAttempt(Symbol('invite-member'))}>
                                Invite
                            </Button>
                        )}
                    </Stack>
                    <Separator />
                </Stack>
                <InvitationTable {...state} />
            </Stack>
            {invitationAttempt !== null && (
                <InviteMember
                    base={base}
                    canInviteAdmin={canInviteAdmin}
                    onSettled={invalidateInvitations}
                    onClose={closeInvitation}
                />
            )}
        </>
    );
}

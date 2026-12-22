import {
    Button,
    Empty,
    Heading,
    Separator,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableRow,
    Text
} from '@xlonglink/core/ui';

import { api } from '@/lib/api';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useApi } from '@/lib/hooks/use-api';
import { useSelection } from '@/lib/hooks/use-selection';
import { useAction } from '@/platform/hooks/use-action';
import type { OrganizationContext } from '@/platform/layouts/organization';
import * as permissions from '@/platform/permissions';
import { InviteMember } from '@/platform/routes/orgs/dialogs/invite-member';

function useInvitationList(base: string) {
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

    return { invitations, revoking, revokeInvitation, invalidateInvitations };
}

function InvitationTable({
    invitations,
    revoking,
    revokeInvitation,
    canMaintain
}: Omit<ReturnType<typeof useInvitationList>, 'invalidateInvitations'> & { canMaintain: boolean }) {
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
    const [invitationAttempt, setInvitationAttempt, closeInvitation] = useSelection<symbol>();
    const canMaintain = permissions.canMaintain(role);
    const { invalidateInvitations, ...table } = useInvitationList(base);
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
                <InvitationTable {...table} canMaintain={canMaintain} />
            </Stack>
            {invitationAttempt !== null && (
                <InviteMember
                    base={base}
                    canInviteAdmin={permissions.canAdminister(role)}
                    onSettled={invalidateInvitations}
                    onClose={closeInvitation}
                />
            )}
        </>
    );
}

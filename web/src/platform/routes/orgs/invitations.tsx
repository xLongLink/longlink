import { Button, TableCell, TableRow, Text } from '@xlonglink/core/ui';

import { api } from '@/lib/api';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useApi } from '@/lib/hooks/use-api';
import { useSelection } from '@/lib/hooks/use-selection';
import { SettingsTable } from '@/platform/components/settings-table';
import { useAction } from '@/platform/hooks/use-action';
import type { OrganizationContext } from '@/platform/layouts/organization';
import * as permissions from '@/platform/permissions';
import { InviteMember } from '@/platform/routes/orgs/dialogs/invite-member';

/** Owns invitation drafts and actions only while their section is active. */
export default function InvitationsSection({ base, role }: { base: string; role: OrganizationContext['role'] }) {
    const [invitationAttempt, setInvitationAttempt, closeInvitation] = useSelection<symbol>();
    const canMaintain = permissions.canMaintain(role);
    const path = `${base}/invitations`;
    const [invitations, invalidateInvitations] = useApi(path, schemas.zOrganizationInvitationResponse.array());
    const { isPending: revoking, run } = useAction();

    function revokeInvitation(id: string) {
        run(async () => {
            await api.delete(`${path}/${id}`);
            await invalidateInvitations();
        });
    }

    return (
        <>
            <SettingsTable
                title="Invitations"
                columns={canMaintain ? 3 : 2}
                action={
                    canMaintain && (
                        <Button size="sm" onClick={() => setInvitationAttempt(Symbol('invite-member'))}>
                            Invite
                        </Button>
                    )
                }
            >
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
            </SettingsTable>
            {invitationAttempt !== null && (
                <InviteMember
                    path={path}
                    canInviteAdmin={permissions.canAdminister(role)}
                    onSettled={invalidateInvitations}
                    onClose={closeInvitation}
                />
            )}
        </>
    );
}

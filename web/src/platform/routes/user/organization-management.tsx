import { useSuspenseQueries } from '@tanstack/react-query';
import {
    Avatar,
    Button,
    Empty,
    Heading,
    Link,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableRow,
    Text
} from '@xlonglink/core/ui';

import { api } from '@/lib/api';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useApiInvalidation } from '@/lib/hooks/use-api-invalidation';
import { useDialog, useSelection } from '@/lib/hooks/use-selection';
import { apiQueryOptions } from '@/lib/react-query';
import { MembershipConfirmation } from '@/platform/components/membership-confirmation';
import CreateOrganization from '@/platform/routes/user/dialogs/create-organization';

const membershipsPath = '/api/v1/me/organizations';
const invitationsPath = '/api/v1/me/invitations';
const queries = [
    apiQueryOptions(membershipsPath, schemas.zUserOrganizationMembership.array()),
    apiQueryOptions(invitationsPath, schemas.zUserOrganizationInvitation.array())
] as const;

type Invitation = ReturnType<typeof schemas.zUserOrganizationInvitation.parse>;
type Membership = ReturnType<typeof schemas.zUserOrganizationMembership.parse>;

function InvitationActions({ row }: { row: Invitation }) {
    const [action, select, close] = useSelection<{ accept: boolean }>();
    const invalidateMemberships = useApiInvalidation(membershipsPath);
    const invalidateInvitations = useApiInvalidation(invitationsPath);
    const accept = action?.accept;
    const { name } = row.organization;

    async function confirm() {
        const path = `${invitationsPath}/${row.id}`;
        try {
            await (accept ? api.post(`${path}/accept`) : api.delete(path));
        } finally {
            // Refresh even when the invitation expired or was revoked before confirmation.
            const refresh = invalidateInvitations();
            await (accept ? Promise.all([refresh, invalidateMemberships()]) : refresh);
            close();
        }
    }

    return (
        <Stack direction="horizontal" gap={2} justify="end">
            <Button size="sm" variant="outline" onClick={() => select({ accept: false })}>
                Decline
            </Button>
            <Button size="sm" variant="primary" onClick={() => select({ accept: true })}>
                Accept
            </Button>
            {action && (
                <MembershipConfirmation
                    destructive={!accept}
                    title={accept ? 'Accept invitation' : 'Decline invitation'}
                    description={
                        accept
                            ? `Accept the invitation to join ${name}?`
                            : `Decline the invitation to ${name}? You will need a new invitation to join.`
                    }
                    actionLabel={accept ? 'Accept' : 'Decline'}
                    onClose={close}
                    onConfirm={confirm}
                />
            )}
        </Stack>
    );
}

export default function OrganizationManagement() {
    const { isOpen, open, close } = useDialog();
    const refresh = useApiInvalidation(membershipsPath);
    const [{ data: memberships }, { data: invitations }] = useSuspenseQueries({ queries });
    const hasInvitations = invitations.length > 0;
    const rows = [...invitations, ...memberships].map((row: Invitation | Membership) => {
        const { organization, role } = row;
        const invited = 'id' in row;
        return (
            <TableRow key={invited ? row.id : organization.id}>
                <TableCell>
                    <Stack direction="horizontal" gap={3} align="center">
                        <Avatar shape="rounded" name={organization.name} />
                        <Stack align="start" gap={0}>
                            {invited ? (
                                <Text>{organization.name}</Text>
                            ) : (
                                <Link href={`/editor/orgs/${organization.id}/settings`}>{organization.name}</Link>
                            )}
                            <Text size="xs" tone="muted">
                                {invited ? `Invitation · ${role}` : role}
                            </Text>
                        </Stack>
                    </Stack>
                </TableCell>
                {hasInvitations && <TableCell align="end">{invited && <InvitationActions row={row} />}</TableCell>}
            </TableRow>
        );
    });
    return (
        <Stack gap={4}>
            <Stack direction="horizontal" wrap="wrap" align="center" justify="between">
                <Heading level={1}>Organizations</Heading>
                <Button size="sm" onClick={open}>
                    Create Organization
                </Button>
            </Stack>
            {rows.length ? (
                <Table wrap>
                    <TableBody>{rows}</TableBody>
                </Table>
            ) : (
                <Empty title="Create an organization or accept an invitation to join one." />
            )}
            {isOpen && <CreateOrganization onSaved={refresh} onClose={close} />}
        </Stack>
    );
}

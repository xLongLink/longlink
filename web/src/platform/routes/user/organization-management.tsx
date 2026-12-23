import { useSuspenseQueries } from '@tanstack/react-query';
import {
    Avatar,
    Badge,
    Button,
    Empty,
    Heading,
    Link,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
    Text
} from '@xlonglink/core/ui';
import { Plus } from 'lucide-react';

import { api } from '@/lib/api';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useApiInvalidation } from '@/lib/hooks/use-api-invalidation';
import { useSelection } from '@/lib/hooks/use-selection';
import { apiQueryOptions } from '@/lib/react-query';
import { MembershipConfirmation } from '@/platform/components/membership-confirmation';
import { SettingsTable } from '@/platform/components/settings-table';
import CreateOrganization from '@/platform/routes/user/dialogs/create-organization';

const membershipsPath = '/api/v1/me/organizations';
const invitationsPath = '/api/v1/me/invitations';
const queries = [
    apiQueryOptions(membershipsPath, schemas.zUserOrganizationMembership.array()),
    apiQueryOptions(invitationsPath, schemas.zUserOrganizationInvitation.array())
] as const;

type Selection = { type: 'create' } | { type: 'accept' | 'decline'; id: string; name: string };
type Invitation = ReturnType<typeof schemas.zUserOrganizationInvitation.parse>;
type Membership = ReturnType<typeof schemas.zUserOrganizationMembership.parse>;

function InvitationActions({ row, setSelected }: { row: Invitation; setSelected: (selection: Selection) => void }) {
    function choose(type: 'accept' | 'decline') {
        setSelected({ type, id: row.id, name: row.organization.name });
    }
    return (
        <Stack direction="horizontal" gap={2} justify="end">
            <Button size="sm" variant="outline" onClick={() => choose('decline')}>
                Decline
            </Button>
            <Button size="sm" variant="primary" onClick={() => choose('accept')}>
                Accept
            </Button>
        </Stack>
    );
}

function OrganizationList({
    presentation,
    setSelected
}: {
    presentation: 'overview' | 'settings';
    setSelected: (selection: Selection) => void;
}) {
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
                                <Stack direction="horizontal" gap={1} align="center">
                                    <Link href={`/orgs/${organization.id}`}>{organization.name}</Link>
                                    {presentation === 'settings' && <Badge variant="secondary">{role}</Badge>}
                                </Stack>
                            )}
                            <Text size="xs" tone="muted">
                                {invited ? `Invitation · ${role}` : 'Organization'}
                            </Text>
                        </Stack>
                    </Stack>
                </TableCell>
                {hasInvitations && (
                    <TableCell align="end">
                        {invited && <InvitationActions row={row} setSelected={setSelected} />}
                    </TableCell>
                )}
            </TableRow>
        );
    });
    function create() {
        setSelected({ type: 'create' });
    }
    if (presentation === 'settings') {
        return (
            <SettingsTable
                title="Organizations"
                columns={hasInvitations ? 2 : 1}
                action={
                    <Button size="sm" onClick={create}>
                        Create Organization
                    </Button>
                }
            >
                {rows}
            </SettingsTable>
        );
    }
    if (!rows.length) {
        return (
            <Stack fill align="center" justify="center">
                <Empty
                    icon="building-2"
                    title={<h1>Your Organizations</h1>}
                    description="Create an organization or accept an invitation to join one."
                >
                    <Link variant="outline" href="/docs/" isExternalLink>
                        Read the docs
                    </Link>
                    <Button onClick={create}>
                        <Plus size="1rem" aria-hidden="true" />
                        Create organization
                    </Button>
                </Empty>
            </Stack>
        );
    }
    return (
        <Stack gap={4}>
            <Stack direction="horizontal" wrap="wrap" align="center" justify="between">
                <Heading level={1}>Organizations</Heading>
                <Button onClick={create}>Create Organization</Button>
            </Stack>
            <Table wrap>
                <TableHeader>
                    <TableRow>
                        <TableHead>Name</TableHead>
                        {hasInvitations && <TableHead align="end" />}
                    </TableRow>
                </TableHeader>
                <TableBody>{rows}</TableBody>
            </Table>
        </Stack>
    );
}

function MembershipDialog({ selected, onClose }: { selected: Selection; onClose: () => void }) {
    const invalidateMemberships = useApiInvalidation(membershipsPath);
    const invalidateInvitations = useApiInvalidation(invitationsPath);
    if (selected.type === 'create') {
        return <CreateOrganization onSaved={invalidateMemberships} onClose={onClose} />;
    }

    const accept = selected.type === 'accept';
    const path = `${invitationsPath}/${selected.id}`;
    async function confirm() {
        try {
            await (accept ? api.post(`${path}/accept`) : api.delete(path));
        } finally {
            // Refresh even when the invitation expired or was revoked before confirmation.
            const refresh = invalidateInvitations();
            await (accept ? Promise.all([refresh, invalidateMemberships()]) : refresh);
            onClose();
        }
    }
    return (
        <MembershipConfirmation
            destructive={!accept}
            title={accept ? 'Accept invitation' : 'Decline invitation'}
            description={
                accept
                    ? `Accept the invitation to join ${selected.name}?`
                    : `Decline the invitation to ${selected.name}? You will need a new invitation to join.`
            }
            actionLabel={accept ? 'Accept' : 'Decline'}
            onClose={onClose}
            onConfirm={confirm}
        />
    );
}

/** Owns membership loading, pending invitations, and organization creation for the overview and account settings. */
export default function OrganizationManagement({ presentation }: { presentation: 'overview' | 'settings' }) {
    const [selected, setSelected, closeSelected] = useSelection<Selection>();
    return (
        <>
            <OrganizationList presentation={presentation} setSelected={setSelected} />
            {selected && <MembershipDialog selected={selected} onClose={closeSelected} />}
        </>
    );
}

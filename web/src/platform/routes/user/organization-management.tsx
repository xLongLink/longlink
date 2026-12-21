import { api } from '@/lib/api';
import { Plus } from 'lucide-react';
import { Link } from '@/components/ui/link';
import { apiQueryOptions } from '@/lib/react-query';
import { useSelection } from '@/lib/hooks/use-selection';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useQueryClient, useSuspenseQueries } from '@tanstack/react-query';
import CreateOrganization from '@/platform/routes/user/dialogs/create-organization';
import { MembershipConfirmation } from '@/platform/components/membership-confirmation';
import {
    Box,
    Text,
    Stack,
    Badge,
    Empty,
    Button,
    Avatar,
    Heading,
    Separator,
    Table,
    TableHeader,
    TableBody,
    TableRow,
    TableHead,
    TableCell
} from '@xlonglink/core/ui';

const membershipsQuery = apiQueryOptions('/api/v1/me/organizations', schemas.zUserOrganizationMembership.array());

const invitationsQuery = apiQueryOptions('/api/v1/me/invitations', schemas.zUserOrganizationInvitation.array());

function useOrganizations() {
    const [selected, setSelected, closeSelected] = useSelection<
        { type: 'create' } | { type: 'accept' | 'decline'; id: string; name: string }
    >();

    const client = useQueryClient();

    // Start independent account reads together, retaining their separate cache entries.
    const [{ data: memberships }, { data: invitations }] = useSuspenseQueries({
        queries: [membershipsQuery, invitationsQuery]
    });

    async function invalidateMemberships() {
        await client.invalidateQueries({ queryKey: membershipsQuery.queryKey, exact: true });
    }

    // List pending invitations above memberships in the same organization table.
    const rows: ((typeof invitations)[number] | (typeof memberships)[number])[] = [...invitations, ...memberships];
    return {
        rows,
        selected,
        setSelected,
        closeSelected,
        client,
        invalidateMemberships,
        hasInvitations: invitations.length > 0
    };
}

type Organizations = ReturnType<typeof useOrganizations>;
type Row = Organizations['rows'][number];
interface ListProps {
    settings: boolean;
    organizations: Organizations;
}

function OrganizationName({ row, settings }: { row: Row; settings: boolean }) {
    if ('id' in row) {
        return <Text>{row.organization.name}</Text>;
    }
    if (settings) {
        return (
            <Stack direction="horizontal" gap={1} align="center">
                <Link href={`/orgs/${row.organization.id}`}>{row.organization.name}</Link>
                <Badge variant="secondary">{row.role}</Badge>
            </Stack>
        );
    }

    return <Link href={`/orgs/${row.organization.id}`}>{row.organization.name}</Link>;
}

function InvitationActions({
    row,
    setSelected
}: {
    row: Extract<Row, { id: string }>;
    setSelected: Organizations['setSelected'];
}) {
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

function OrganizationRows({ settings, organizations }: ListProps) {
    const { rows, setSelected, hasInvitations } = organizations;
    return (
        <TableBody>
            {rows.map((row) => {
                const isInvitation = 'id' in row;
                return (
                    <TableRow key={isInvitation ? row.id : row.organization.id}>
                        <TableCell>
                            <Stack direction="horizontal" gap={3} align="center">
                                <Avatar shape="rounded" name={row.organization.name} />
                                <Stack align="start" gap={0}>
                                    <OrganizationName row={row} settings={settings} />
                                    <Text size="xs" tone="muted">
                                        {isInvitation ? `Invitation · ${row.role}` : 'Organization'}
                                    </Text>
                                </Stack>
                            </Stack>
                        </TableCell>
                        {hasInvitations && (
                            <TableCell align="end">
                                {isInvitation ? <InvitationActions row={row} setSelected={setSelected} /> : null}
                            </TableCell>
                        )}
                    </TableRow>
                );
            })}
            {rows.length === 0 && (
                <TableRow>
                    <TableCell colSpan={hasInvitations ? 2 : 1} align="center">
                        <Empty title="No data" />
                    </TableCell>
                </TableRow>
            )}
        </TableBody>
    );
}

function OrganizationList({ settings, organizations }: ListProps) {
    const { setSelected, hasInvitations } = organizations;
    return (
        <Stack gap={settings ? 0 : 4}>
            <Stack gap={4}>
                <Stack direction="horizontal" wrap="wrap" align={settings ? 'end' : 'center'} justify="between">
                    <Heading level={settings ? 2 : 1} trim={settings}>
                        Organizations
                    </Heading>
                    <Button size={settings ? 'sm' : 'default'} onClick={() => setSelected({ type: 'create' })}>
                        Create Organization
                    </Button>
                </Stack>
                {settings && <Separator />}
            </Stack>
            <Table wrap>
                {!settings && (
                    <TableHeader>
                        <TableRow>
                            <TableHead>Name</TableHead>
                            {hasInvitations && <TableHead align="end" />}
                        </TableRow>
                    </TableHeader>
                )}
                <OrganizationRows settings={settings} organizations={organizations} />
            </Table>
        </Stack>
    );
}

function MembershipDialogs({ selected, closeSelected, client, invalidateMemberships }: Organizations) {
    return (
        <>
            {selected?.type === 'create' && (
                <CreateOrganization onSaved={invalidateMemberships} onClose={closeSelected} />
            )}
            {selected && selected.type !== 'create' && (
                <MembershipConfirmation
                    destructive={selected.type === 'decline'}
                    title={selected.type === 'accept' ? 'Accept invitation' : 'Decline invitation'}
                    description={
                        selected.type === 'accept'
                            ? `Accept the invitation to join ${selected.name}?`
                            : `Decline the invitation to ${selected.name}? You will need a new invitation to join.`
                    }
                    actionLabel={selected.type === 'accept' ? 'Accept' : 'Decline'}
                    onClose={closeSelected}
                    onConfirm={async () => {
                        // Apply only the confirmed invitation action.
                        try {
                            await (selected.type === 'accept'
                                ? api.post(`/api/v1/me/invitations/${selected.id}/accept`)
                                : api.delete(`/api/v1/me/invitations/${selected.id}`));
                        } finally {
                            // Refresh even when the invitation expired or was revoked before confirmation.
                            await Promise.all([
                                client.invalidateQueries({ queryKey: invitationsQuery.queryKey, exact: true }),
                                ...(selected.type === 'accept' ? [invalidateMemberships()] : [])
                            ]);
                            closeSelected();
                        }
                    }}
                />
            )}
        </>
    );
}

/** Owns membership loading, pending invitations, and organization creation for the overview and account settings. */
export default function OrganizationManagement({ presentation }: { presentation: 'overview' | 'settings' }) {
    const organizations = useOrganizations();
    const { rows, setSelected } = organizations;
    const settings = presentation === 'settings';
    return (
        <>
            {!settings && rows.length === 0 ? (
                <Box minHeight="var(--page-content-height)" align="center" justify="center">
                    <Empty
                        icon="building-2"
                        title={<h1>Your Organizations</h1>}
                        description="Create an organization or accept an invitation to join one."
                    >
                        <Link variant="outline" href="/docs/" isExternalLink>
                            Read the docs
                        </Link>
                        <Button onClick={() => setSelected({ type: 'create' })}>
                            <Plus size="1rem" aria-hidden="true" />
                            Create organization
                        </Button>
                    </Empty>
                </Box>
            ) : (
                <OrganizationList settings={settings} organizations={organizations} />
            )}
            <MembershipDialogs {...organizations} />
        </>
    );
}

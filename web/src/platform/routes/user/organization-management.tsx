import { api } from '@/lib/api';
import { Plus } from 'lucide-react';
import { apiQueryOptions } from '@/lib/react-query';
import { useSelection } from '@/lib/hooks/use-selection';
import { useSuspenseQueries } from '@tanstack/react-query';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useApiInvalidation } from '@/lib/hooks/use-api-invalidation';
import CreateOrganization from '@/platform/routes/user/dialogs/create-organization';
import { MembershipConfirmation } from '@/platform/components/membership-confirmation';
import {
    Box,
    Link,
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

const membershipsPath = '/api/v1/me/organizations';
const invitationsPath = '/api/v1/me/invitations';
const queries = [
    apiQueryOptions(membershipsPath, schemas.zUserOrganizationMembership.array()),
    apiQueryOptions(invitationsPath, schemas.zUserOrganizationInvitation.array())
] as const;

type Selection = { type: 'create' } | { type: 'accept' | 'decline'; id: string; name: string };
type Row =
    | ReturnType<typeof schemas.zUserOrganizationInvitation.parse>
    | ReturnType<typeof schemas.zUserOrganizationMembership.parse>;
interface ListProps {
    settings: boolean;
    rows: Row[];
    hasInvitations: boolean;
    setSelected: (selection: Selection) => void;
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
    setSelected: ListProps['setSelected'];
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

function OrganizationRows({ settings, rows, setSelected, hasInvitations }: ListProps) {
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

function OrganizationList(props: ListProps) {
    const { settings, setSelected, hasInvitations } = props;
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
                <OrganizationRows {...props} />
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
    const [{ data: memberships }, { data: invitations }] = useSuspenseQueries({ queries });
    const rows = [...invitations, ...memberships];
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
                <OrganizationList
                    settings={settings}
                    rows={rows}
                    setSelected={setSelected}
                    hasInvitations={invitations.length > 0}
                />
            )}
            {selected && <MembershipDialog selected={selected} onClose={closeSelected} />}
        </>
    );
}

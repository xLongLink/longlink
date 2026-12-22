import { Dashboard } from '@xlonglink/core/layouts';
import { Avatar, Badge, ConfirmationProvider, Link, Stack, Text } from '@xlonglink/core/ui';

import { zPageOrganizationIdentity } from '@/lib/generated/platform-api-v1/zod.gen';
import { useApi } from '@/lib/hooks/use-api';
import { adminDashboard } from '@/platform/admin';
import { ProfileMenu } from '@/platform/profile';

import { DeleteResource } from './delete-resource';
import { Listing, type ListingColumns } from './listing';
import { useFilters } from './use-filters';

type OrganizationRow = ReturnType<typeof zPageOrganizationIdentity.parse>['items'][number];

const columns: ListingColumns<OrganizationRow> = [
    {
        accessorKey: 'name',
        header: 'Name',
        cell: ({ row: { original: organization } }) => (
            <Stack direction="horizontal" gap={3} align="center">
                <Avatar shape="rounded" name={organization.name} />
                <Stack direction="horizontal" gap={1} align="center">
                    <Link href={`/orgs/${organization.id}`}>{organization.name}</Link>
                    {organization.status !== 'running' && (
                        <Badge variant={organization.status === 'creating' ? 'secondary' : 'destructive'}>
                            {organization.status === 'creating' ? 'Creating' : 'Failed'}
                        </Badge>
                    )}
                </Stack>
            </Stack>
        )
    }
];

function OrganizationDetails({ metadata }: { metadata: OrganizationRow }) {
    return (
        <Stack gap={2}>
            <Text>
                <Text weight="bold">Status</Text>{' '}
                <Badge variant={metadata.status === 'failed' ? 'destructive' : 'secondary'}>{metadata.status}</Badge>
            </Text>
            <Text>
                <Text weight="bold">ID</Text> {metadata.id}
            </Text>
        </Stack>
    );
}

export default function Organizations() {
    const filters = useFilters();
    const [organizations, invalidate] = useApi(`/api/v1/organizations${filters.suffix}`, zPageOrganizationIdentity);

    return (
        <Dashboard {...adminDashboard} sidebarFooter={<ProfileMenu />}>
            <Stack fill container={1056} gap={8} padding={2}>
                <ConfirmationProvider>
                    <Listing
                        title="Organizations"
                        placeholder="Search by name"
                        filters={filters}
                        data={organizations}
                        columns={columns}
                        metadata={{
                            title: 'Organization metadata',
                            details: OrganizationDetails,
                            footer: (metadata, close) => (
                                <DeleteResource
                                    title="Delete organization"
                                    description={`Delete organization ${metadata.name}?`}
                                    path={`/api/v1/organizations/${metadata.id}`}
                                    onClose={close}
                                    invalidate={invalidate}
                                />
                            )
                        }}
                    />
                </ConfirmationProvider>
            </Stack>
        </Dashboard>
    );
}

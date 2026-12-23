import { Avatar, Badge, Link, Stack, Text } from '@xlonglink/core/ui';

import { zPageOrganizationIdentity } from '@/lib/generated/platform-api-v1/zod.gen';

import { Listing, type ListingColumns } from './listing';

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
    return (
        <Listing
            title="Organizations"
            placeholder="Search by name"
            path="/api/v1/organizations"
            schema={zPageOrganizationIdentity}
            columns={columns}
            metadata={{
                title: 'Organization metadata',
                details: OrganizationDetails,
                deletion: {
                    title: 'Delete organization',
                    description: (metadata) => `Delete organization ${metadata.name}?`
                }
            }}
        />
    );
}

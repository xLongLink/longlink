import { Avatar, Link, Stack } from '@xlonglink/core/ui';

import { zPageOrganizationIdentity } from '@/lib/generated/platform-api-v1/zod.gen';
import { StatusBadge } from '@/platform/components/status-badge';
import { Listing, type ListingColumns } from '@/platform/routes/admin/listing';
import { MetadataStatus } from '@/platform/routes/admin/metadata';

type OrganizationRow = ReturnType<typeof zPageOrganizationIdentity.parse>['items'][number];

const columns: ListingColumns<OrganizationRow> = [
    {
        accessorKey: 'name',
        header: 'Name',
        cell: ({ row: { original: organization } }) => (
            <Stack direction="horizontal" gap={3} align="center">
                <Avatar shape="rounded" name={organization.name} />
                <Stack direction="horizontal" gap={1} align="center">
                    <Link href={`/editor/orgs/${organization.id}/settings`}>{organization.name}</Link>
                    <StatusBadge status={organization.status} />
                </Stack>
            </Stack>
        )
    }
];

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
                details: ({ id, status }) => ({ Status: <MetadataStatus status={status} />, ID: id }),
                deletion: {
                    title: 'Delete organization',
                    description: (metadata) => `Delete organization ${metadata.name}?`
                }
            }}
        />
    );
}

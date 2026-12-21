import { api } from '@/lib/api';
import { useFilters } from './use-filters';
import { Link } from '@/components/ui/link';
import { useMetadata } from './use-metadata';
import { useApi } from '@/lib/hooks/use-api';
import { useConfirm } from '@xlonglink/core/hooks';
import { Listing, type ListingColumns } from './listing';
import { Text, Stack, Badge, Button, Dialog, Avatar } from '@xlonglink/core/ui';
import { zPageOrganizationIdentity } from '@/lib/generated/platform-api-v1/zod.gen';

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

function DeleteOrganization({
    metadata,
    onClose,
    invalidate
}: {
    metadata: OrganizationRow;
    onClose: () => void;
    invalidate: () => Promise<void>;
}) {
    const confirm = useConfirm();
    return (
        <Button
            type="button"
            variant="destructive"
            onClick={() => {
                onClose();
                confirm({
                    title: 'Delete organization',
                    description: `Delete organization ${metadata.name}?`,
                    actionLabel: 'Delete',
                    actionVariant: 'destructive',
                    onAction: async () => {
                        await api.delete(`/api/v1/organizations/${metadata.id}`);
                        await invalidate();
                    }
                });
            }}
        >
            Delete
        </Button>
    );
}

export default function Organizations() {
    const filters = useFilters();
    const [organizations, invalidate] = useApi(`/api/v1/organizations${filters.suffix}`, zPageOrganizationIdentity);
    const [metadata, selectMetadata] = useMetadata(organizations.items);

    return (
        <Listing
            title="Organizations"
            placeholder="Search by name"
            filters={filters}
            data={organizations}
            onMetadata={selectMetadata}
            columns={columns}
        >
            {metadata && (
                <Dialog
                    open
                    onOpenChange={(open) => {
                        if (!open) selectMetadata(null);
                    }}
                    title="Organization metadata"
                    footer={
                        <DeleteOrganization
                            metadata={metadata}
                            onClose={() => selectMetadata(null)}
                            invalidate={invalidate}
                        />
                    }
                >
                    <OrganizationDetails metadata={metadata} />
                </Dialog>
            )}
        </Listing>
    );
}

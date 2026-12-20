import { api } from '@/lib/api';
import { Listing } from './listing';
import { useFilters } from './use-filters';
import { Link } from '@/components/ui/link';
import { useMetadata } from './use-metadata';
import { useApi } from '@/lib/hooks/use-api';
import { useConfirm } from '@xlonglink/core/hooks';
import { Text, Stack, Badge, Button, Dialog, Avatar } from '@xlonglink/core/ui';
import { zPageOrganizationIdentity } from '@/lib/generated/platform-api-v1/zod.gen';

export default function Organizations() {
    const confirm = useConfirm();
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
            columns={[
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
            ]}
        >
            {metadata && (
                <Dialog
                    open
                    onOpenChange={(open) => {
                        if (!open) selectMetadata(null);
                    }}
                    title="Organization metadata"
                    footer={
                        <Button
                            type="button"
                            variant="destructive"
                            onClick={() => {
                                selectMetadata(null);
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
                    }
                >
                    <Stack gap={2}>
                        <Text>
                            <Text weight="bold">Status</Text>{' '}
                            <Badge variant={metadata.status === 'failed' ? 'destructive' : 'secondary'}>
                                {metadata.status}
                            </Badge>
                        </Text>
                        <Text>
                            <Text weight="bold">ID</Text> {metadata.id}
                        </Text>
                    </Stack>
                </Dialog>
            )}
        </Listing>
    );
}

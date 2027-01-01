import { Stack, Text } from '@xlonglink/core/ui';

import { zPageComputeRegistryResponse } from '@/lib/generated/platform-api-v1/zod.gen';
import { ComputeRegistration } from '@/platform/routes/admin/dialogs/compute-registration';
import { Listing, type ListingColumns } from '@/platform/routes/admin/listing';

type ComputeRow = ReturnType<typeof zPageComputeRegistryResponse.parse>['items'][number];

const columns: ListingColumns<ComputeRow> = [
    {
        accessorKey: 'name',
        header: 'Compute',
        cell: ({ row: { original: compute } }) => (
            <Stack gap={0} align="start">
                <Text>{compute.name}</Text>
                <Text size="xs" tone="muted">
                    {compute.gateway_url}
                </Text>
            </Stack>
        )
    }
];

export default function Compute() {
    return (
        <Listing
            title="Compute"
            placeholder="Search by name or endpoint"
            path="/api/v1/computes"
            schema={zPageComputeRegistryResponse}
            columns={columns}
            action={{ label: 'Register Compute', dialog: ComputeRegistration }}
            metadata={{
                title: 'Compute metadata',
                details: (compute) => ({
                    Gateway: compute.gateway_url,
                    'Database storage class': compute.database_storage_class,
                    ID: compute.id,
                    'Storage endpoint': compute.storage_endpoint
                }),
                deletion: {
                    title: 'Delete compute',
                    description: (metadata) =>
                        `Remove compute ${metadata.name} from the LongLink Platform? Its Kubernetes resources will remain unchanged.`
                }
            }}
        />
    );
}

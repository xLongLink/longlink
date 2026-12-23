import { Stack, Text } from '@xlonglink/core/ui';

import { zPageComputeRegistryResponse } from '@/lib/generated/platform-api-v1/zod.gen';

import { ComputeRegistration } from './dialogs/compute-registration';
import { Listing, type ListingColumns } from './listing';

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

function ComputeDetails({ metadata }: { metadata: ComputeRow }) {
    return (
        <Stack gap={2}>
            <Text>
                <Text weight="bold">Gateway</Text> {metadata.gateway_url}
            </Text>
            <Text>
                <Text weight="bold">Database storage class</Text> {metadata.database_storage_class}
            </Text>
            <Text>
                <Text weight="bold">ID</Text> {metadata.id}
            </Text>
            <Text>
                <Text weight="bold">Storage endpoint</Text> {metadata.storage_endpoint}
            </Text>
        </Stack>
    );
}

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
                details: ComputeDetails,
                deletion: {
                    title: 'Delete compute',
                    description: (metadata) =>
                        `Remove compute ${metadata.name} from the LongLink Platform? Its Kubernetes resources will remain unchanged.`
                }
            }}
        />
    );
}

import { Dashboard } from '@xlonglink/core/layouts';
import { ConfirmationProvider, Stack, Text } from '@xlonglink/core/ui';

import { zPageComputeRegistryResponse } from '@/lib/generated/platform-api-v1/zod.gen';
import { useApi } from '@/lib/hooks/use-api';
import { adminDashboard } from '@/platform/admin';
import { ProfileMenu } from '@/platform/profile';

import { DeleteResource } from './delete-resource';
import { ComputeRegistration } from './dialogs/compute-registration';
import { Listing, type ListingColumns } from './listing';
import { useFilters } from './use-filters';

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
    const filters = useFilters();
    const [computes, invalidate] = useApi(`/api/v1/computes${filters.suffix}`, zPageComputeRegistryResponse);

    return (
        <Dashboard {...adminDashboard} sidebarFooter={<ProfileMenu />}>
            <Stack fill container={1056} gap={8} padding={2}>
                <ConfirmationProvider>
                    <Listing
                        title="Compute"
                        placeholder="Search by name or endpoint"
                        filters={filters}
                        data={computes}
                        columns={columns}
                        action={{
                            label: 'Register Compute',
                            dialog: (close) => <ComputeRegistration onSuccess={invalidate} onClose={close} />
                        }}
                        metadata={{
                            title: 'Compute metadata',
                            details: ComputeDetails,
                            footer: (metadata, close) => (
                                <DeleteResource
                                    title="Delete compute"
                                    description={`Remove compute ${metadata.name} from the LongLink Platform? Its Kubernetes resources will remain unchanged.`}
                                    path={`/api/v1/computes/${metadata.id}`}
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

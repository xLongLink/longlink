import { api } from '@/lib/api';
import { Listing } from './listing';
import { useFilters } from './use-filters';
import { useApi } from '@/lib/hooks/use-api';
import { useConfirm } from '@xlonglink/core/hooks';
import { useSelection } from '@/lib/hooks/use-selection';
import { Text, Stack, Button, Dialog } from '@xlonglink/core/ui';
import { ComputeRegistration } from './dialogs/compute-registration';
import { zPageComputeRegistryResponse } from '@/lib/generated/platform-api-v1/zod.gen';

export default function Compute() {
    const confirm = useConfirm();
    const filters = useFilters();
    const [dialog, setDialog, closeDialog] = useSelection<
        { kind: 'registration' } | { kind: 'metadata'; id: string }
    >();
    const [computes, invalidate] = useApi(`/api/v1/computes${filters.suffix}`, zPageComputeRegistryResponse);

    // Use current metadata and clear missing selections so returning to a page cannot reopen the dialog.
    const metadata = dialog?.kind === 'metadata' ? computes.items.find((item) => item.id === dialog.id) : undefined;
    if (dialog?.kind === 'metadata' && !metadata) setDialog(null);

    return (
        <Listing
            title="Compute"
            placeholder="Search by name or endpoint"
            filters={filters}
            data={computes}
            action={<Button onClick={() => setDialog({ kind: 'registration' })}>Register Compute</Button>}
            onMetadata={(id) => setDialog({ kind: 'metadata', id })}
            columns={[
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
            ]}
        >
            {dialog?.kind === 'registration' && (
                <ComputeRegistration
                    onSuccess={async () => {
                        await invalidate();
                        closeDialog();
                    }}
                    onClose={closeDialog}
                />
            )}
            {metadata && (
                <Dialog
                    open
                    onOpenChange={(open) => {
                        if (!open) closeDialog();
                    }}
                    title="Compute metadata"
                    footer={
                        <Button
                            type="button"
                            variant="destructive"
                            onClick={() => {
                                closeDialog();
                                confirm({
                                    title: 'Delete compute',
                                    description: `Remove compute ${metadata.name} from the LongLink Platform? Its Kubernetes resources will remain unchanged.`,
                                    actionLabel: 'Delete',
                                    actionVariant: 'destructive',
                                    onAction: async () => {
                                        await api.delete(`/api/v1/computes/${metadata.id}`);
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
                </Dialog>
            )}
        </Listing>
    );
}

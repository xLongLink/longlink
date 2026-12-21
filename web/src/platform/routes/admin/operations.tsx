import { Listing } from './listing';
import { useFilters } from './use-filters';
import { useMetadata } from './use-metadata';
import { useApi } from '@/lib/hooks/use-api';
import { zPageOperationResponse } from '@/lib/generated/platform-api-v1/zod.gen';
import { Icon, Text, Stack, Badge, Dialog, Avatar, Timestamp } from '@xlonglink/core/ui';

const kinds = {
    'solution.deploy': 'Solution deployment',
    'solution.delete': 'Solution deletion',
    'organization.create': 'Organization creation',
    'organization.delete': 'Organization deletion'
};

const statuses = { scheduled: 'Planned', active: 'Active', completed: 'Completed', failed: 'Failed' };

export default function Operations() {
    const filters = useFilters();
    const [operations] = useApi(`/api/v1/operations${filters.suffix}`, zPageOperationResponse);
    const [metadata, selectMetadata] = useMetadata(operations.items);

    return (
        <Listing
            title="Operations"
            placeholder="Search by operation kind or resource name"
            filters={filters}
            data={operations}
            onMetadata={selectMetadata}
            columns={[
                {
                    accessorKey: 'kind',
                    header: 'Operation',
                    cell: ({ row: { original: operation } }) => (
                        <Stack gap={0} align="start">
                            <Text>{kinds[operation.kind]}</Text>
                            <Stack direction="horizontal" gap={1} align="center" wrap="wrap">
                                <Badge variant={operation.status === 'failed' ? 'destructive' : 'secondary'}>
                                    {statuses[operation.status]}
                                </Badge>
                                {operation.finished_at !== null && operation.finished_at !== '' && (
                                    <Timestamp value={operation.finished_at} />
                                )}
                            </Stack>
                        </Stack>
                    )
                },
                {
                    accessorKey: 'resource_name',
                    header: 'Resource',
                    cell: ({ row: { original: operation } }) => {
                        const solution = operation.kind.startsWith('solution.');
                        return (
                            <Stack direction="horizontal" gap={3} align="center">
                                {solution ? (
                                    <Icon icon="boxes" size="lg" tone="muted" />
                                ) : (
                                    <Avatar
                                        shape="rounded"
                                        name={operation.resource_name ?? operation.target_id}
                                        aria-hidden="true"
                                    />
                                )}
                                <Stack gap={0} align="start">
                                    <Text>{operation.resource_name ?? 'Resource unavailable'}</Text>
                                    <Text size="xs" tone="muted">
                                        {solution ? 'Solution' : 'Organization'}
                                    </Text>
                                </Stack>
                            </Stack>
                        );
                    }
                }
            ]}
        >
            {metadata && (
                <Dialog
                    open
                    onOpenChange={(open) => {
                        if (!open) selectMetadata(null);
                    }}
                    title="Operation metadata"
                >
                    <Stack gap={2}>
                        <Text>
                            <Text weight="bold">Operation</Text> {metadata.kind}
                        </Text>
                        <Text>
                            <Text weight="bold">Status</Text>{' '}
                            <Badge variant={metadata.status === 'failed' ? 'destructive' : 'secondary'}>
                                {metadata.status}
                            </Badge>
                        </Text>
                        <Text>
                            <Text weight="bold">ID</Text> {metadata.id}
                        </Text>
                        <Text>
                            <Text weight="bold">Target</Text> {metadata.target_id}
                        </Text>
                        <Text>
                            <Text weight="bold">Created</Text> <Timestamp value={metadata.created_at} />
                        </Text>
                        {metadata.finished_at !== null && metadata.finished_at !== '' && (
                            <Text>
                                <Text weight="bold">Finished</Text> <Timestamp value={metadata.finished_at} />
                            </Text>
                        )}
                        {Boolean(metadata.failed) && (
                            <Text>
                                <Text weight="bold">Reason</Text> {metadata.failed}
                            </Text>
                        )}
                    </Stack>
                </Dialog>
            )}
        </Listing>
    );
}

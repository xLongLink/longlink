import { Avatar, Badge, Icon, Stack, Text, Timestamp } from '@xlonglink/core/ui';

import { zPageOperationResponse } from '@/lib/generated/platform-api-v1/zod.gen';
import { Listing, type ListingColumns } from '@/platform/routes/admin/listing';
import { MetadataStatus } from '@/platform/routes/admin/metadata';

const kinds = {
    'solution.deploy': 'Solution deployment',
    'solution.delete': 'Solution deletion',
    'organization.create': 'Organization creation',
    'organization.delete': 'Organization deletion'
};

const statuses = { scheduled: 'Planned', active: 'Active', completed: 'Completed', failed: 'Failed' };

type OperationRow = ReturnType<typeof zPageOperationResponse.parse>['items'][number];

const columns: ListingColumns<OperationRow> = [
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
                    {operation.finished_at && <Timestamp value={operation.finished_at} />}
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
];

export default function Operations() {
    return (
        <Listing
            title="Operations"
            placeholder="Search by operation kind or resource name"
            path="/api/v1/operations"
            schema={zPageOperationResponse}
            columns={columns}
            metadata={{
                title: 'Operation metadata',
                details: (operation) => ({
                    Operation: operation.kind,
                    Status: <MetadataStatus status={operation.status} />,
                    ID: operation.id,
                    Target: operation.target_id,
                    Created: <Timestamp value={operation.created_at} />,
                    Finished: operation.finished_at && <Timestamp value={operation.finished_at} />,
                    Reason: operation.failed
                })
            }}
        />
    );
}

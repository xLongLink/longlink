import { Avatar, Link, Stack, Text, Timestamp } from '@xlonglink/core/ui';

import { zPageSolutionResponse } from '@/lib/generated/platform-api-v1/zod.gen';
import { StatusBadge } from '@/platform/components/status-badge';

import { Listing, type ListingColumns } from './listing';
import { MetadataStatus } from './metadata';

type SolutionRow = ReturnType<typeof zPageSolutionResponse.parse>['items'][number];

const columns: ListingColumns<SolutionRow> = [
    {
        accessorKey: 'name',
        header: 'Solution',
        cell: ({ row: { original: solution } }) => (
            <Stack gap={0} align="start">
                <Stack direction="horizontal" gap={1} align="center">
                    <Link href={`/editor/orgs/${solution.organization.id}/solutions/${solution.id}`}>
                        {solution.name}
                    </Link>
                    <StatusBadge status={solution.status} />
                </Stack>
                {Boolean(solution.description) && (
                    <Text size="xs" tone="muted">
                        {solution.description}
                    </Text>
                )}
            </Stack>
        )
    },
    {
        accessorKey: 'organization',
        header: 'Organization',
        cell: ({ row: { original: solution } }) => (
            <Stack direction="horizontal" gap={3} align="center">
                <Avatar shape="rounded" name={solution.organization.name} />
                <Link href={`/editor/orgs/${solution.organization.id}`}>{solution.organization.name}</Link>
            </Stack>
        )
    },
    {
        accessorKey: 'image_desired',
        header: 'Image',
        cell: ({ row: { original: solution } }) => (
            <Stack gap={0} align="start">
                <Text>
                    {solution.image_desired.replace(
                        /@sha256:[a-f0-9]{5,}(?<suffix>[a-f0-9]{4})$/u,
                        '@sha25...$<suffix>'
                    )}
                </Text>
                <Text size="xs" tone="muted">
                    Revision: {solution.desired_revision_id ?? 'Not selected'}
                </Text>
            </Stack>
        )
    }
];

export default function Solutions() {
    return (
        <Listing
            title="Solutions"
            placeholder="Search by name, description, or organization"
            path="/api/v1/solutions"
            schema={zPageSolutionResponse}
            columns={columns}
            metadata={{
                title: 'Solution metadata',
                details: (solution) => ({
                    Status: <MetadataStatus status={solution.status} />,
                    Organization: solution.organization.name,
                    'Desired image': solution.image_desired,
                    'Desired revision': solution.desired_revision_id ?? 'Not selected',
                    'Last deployed revision': solution.deployed_revision_id ?? 'Never deployed',
                    ID: solution.id,
                    Description: solution.description,
                    Created: <Timestamp value={solution.created_at} />
                }),
                deletion: { title: 'Delete solution', description: (metadata) => `Delete solution ${metadata.name}?` }
            }}
        />
    );
}

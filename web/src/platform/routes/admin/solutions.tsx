import { Dashboard } from '@xlonglink/core/layouts';
import { Avatar, Badge, ConfirmationProvider, Link, Stack, Text, Timestamp } from '@xlonglink/core/ui';

import { zPageSolutionResponse } from '@/lib/generated/platform-api-v1/zod.gen';
import { useApi } from '@/lib/hooks/use-api';
import { adminDashboard } from '@/platform/admin';
import { ProfileMenu } from '@/platform/profile';

import { DeleteResource } from './delete-resource';
import { Listing, type ListingColumns } from './listing';
import { useFilters } from './use-filters';

type SolutionRow = ReturnType<typeof zPageSolutionResponse.parse>['items'][number];

const columns: ListingColumns<SolutionRow> = [
    {
        accessorKey: 'name',
        header: 'Solution',
        cell: ({ row: { original: solution } }) => (
            <Stack gap={0} align="start">
                <Stack direction="horizontal" gap={1} align="center">
                    <Link href={`/orgs/${solution.organization.id}/solutions/${solution.id}`}>{solution.name}</Link>
                    {solution.status !== 'running' && (
                        <Badge variant={solution.status === 'creating' ? 'secondary' : 'destructive'}>
                            {solution.status === 'creating' ? 'Creating' : 'Failed'}
                        </Badge>
                    )}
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
                <Link href={`/orgs/${solution.organization.id}`}>{solution.organization.name}</Link>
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

function SolutionDetails({ metadata }: { metadata: SolutionRow }) {
    return (
        <Stack gap={2}>
            <Text>
                <Text weight="bold">Status</Text>{' '}
                <Badge variant={metadata.status === 'failed' ? 'destructive' : 'secondary'}>{metadata.status}</Badge>
            </Text>
            <Text>
                <Text weight="bold">Organization</Text> {metadata.organization.name}
            </Text>
            <Text>
                <Text weight="bold">Desired image</Text> {metadata.image_desired}
            </Text>
            <Text>
                <Text weight="bold">Desired revision</Text> {metadata.desired_revision_id ?? 'Not selected'}
            </Text>
            <Text>
                <Text weight="bold">Last deployed revision</Text> {metadata.deployed_revision_id ?? 'Never deployed'}
            </Text>
            <Text>
                <Text weight="bold">ID</Text> {metadata.id}
            </Text>
            {Boolean(metadata.description) && (
                <Text>
                    <Text weight="bold">Description</Text> {metadata.description}
                </Text>
            )}
            <Text>
                <Text weight="bold">Created</Text> <Timestamp value={metadata.created_at} />
            </Text>
        </Stack>
    );
}

export default function Solutions() {
    const filters = useFilters();
    const [solutions, invalidate] = useApi(`/api/v1/solutions${filters.suffix}`, zPageSolutionResponse);

    return (
        <Dashboard {...adminDashboard} sidebarFooter={<ProfileMenu />}>
            <Stack fill container={1056} gap={8} padding={2}>
                <ConfirmationProvider>
                    <Listing
                        title="Solutions"
                        placeholder="Search by name, description, or organization"
                        filters={filters}
                        data={solutions}
                        columns={columns}
                        metadata={{
                            title: 'Solution metadata',
                            details: SolutionDetails,
                            footer: (metadata, close) => (
                                <DeleteResource
                                    title="Delete solution"
                                    description={`Delete solution ${metadata.name}?`}
                                    path={`/api/v1/solutions/${metadata.id}`}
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

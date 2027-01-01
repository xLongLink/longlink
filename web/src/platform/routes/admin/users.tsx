import { Avatar, Stack, Text, Timestamp } from '@xlonglink/core/ui';

import { zPageAdminUserSummary } from '@/lib/generated/platform-api-v1/zod.gen';
import { Listing } from '@/platform/routes/admin/listing';

export default function Users() {
    return (
        <Listing
            title="Users"
            placeholder="Search by name or email"
            path="/api/v1/users"
            schema={zPageAdminUserSummary}
            columns={[
                {
                    accessorKey: 'name',
                    header: 'User',
                    cell: ({ row: { original: user } }) => (
                        <Stack direction="horizontal" gap={3} align="center">
                            <Avatar name={user.name} src={user.avatar} />
                            <Stack gap={0} align="start">
                                <Stack direction="horizontal" gap={1} align="center">
                                    <Text>{user.name}</Text>
                                    <Text size="xs" tone="muted">
                                        {user.administrator ? 'Administrator' : 'User'}
                                    </Text>
                                </Stack>
                                <Text size="xs" tone="muted">
                                    {user.email}
                                </Text>
                            </Stack>
                        </Stack>
                    )
                },
                {
                    id: 'metadata',
                    header: 'Metadata',
                    cell: ({ row: { original: user } }) => (
                        <Stack gap={0} align="start">
                            <Text>
                                Created: <Timestamp value={user.created_at} />
                            </Text>
                            <Text size="xs" tone="muted">
                                ID: {user.id}
                            </Text>
                        </Stack>
                    )
                }
            ]}
        />
    );
}

import { Avatar, Box, Field, Heading, Input, Separator, Stack, Text } from '@xlonglink/core/ui';
import { useState } from 'react';

import { ApiBoundary } from '@/components/api';
import { SettingsMenu } from '@/platform/components/settings-menu';
import { useAuthenticatedUser, useUpdateUser } from '@/platform/hooks/use-user';

import AppearanceSettings from './appearance';
import Connections from './connections';
import { UserDashboard } from './dashboard';
import OrganizationManagement from './organization-management';

export default function Settings() {
    const user = useAuthenticatedUser();
    const [draft, setDraft] = useState<string>();
    const name = draft ?? user.name;
    const userUpdate = useUpdateUser();

    function saveAccount() {
        const trimmed = name.trim();
        if (userUpdate.isPending || !trimmed) return;
        if (trimmed === user.name) {
            setDraft(undefined);
            return;
        }

        userUpdate.mutate({ name: trimmed }, { onSuccess: () => setDraft(undefined) });
    }

    // Keep account editing independent of organization loading and failures.
    const account = (
        <Stack gap={8}>
            <Stack gap={4}>
                <Box minHeight="2rem" align="end">
                    <Heading level={2} trim>
                        Account
                    </Heading>
                </Box>
                <Separator />
                <Field label="Username" id="account-name" required>
                    <Input
                        value={name}
                        aria-required
                        readOnly={userUpdate.isPending}
                        onChange={setDraft}
                        onBlur={saveAccount}
                    />
                </Field>
            </Stack>
            <AppearanceSettings />
        </Stack>
    );

    return (
        <UserDashboard label="Settings">
            <title>Account Settings | LongLink</title>
            <Stack gap={8}>
                <Stack direction="horizontal" align="center" gap={3}>
                    <Avatar name={name} src={user.avatar} />
                    <Stack gap={0}>
                        <Heading level={1} size={4}>
                            {name}
                        </Heading>
                        <Text size="xs" tone="muted">
                            {user.email}
                        </Text>
                    </Stack>
                </Stack>
                <SettingsMenu
                    items={[
                        { value: 'account', label: 'Account', icon: 'user-round', content: account },
                        {
                            value: 'organizations',
                            label: 'Organizations',
                            icon: 'building-2',
                            content: (
                                <ApiBoundary>
                                    <OrganizationManagement presentation="settings" />
                                </ApiBoundary>
                            )
                        },
                        {
                            value: 'connections',
                            label: 'Connected apps',
                            icon: 'plug',
                            content: (
                                <ApiBoundary>
                                    <Connections />
                                </ApiBoundary>
                            )
                        }
                    ]}
                />
            </Stack>
        </UserDashboard>
    );
}

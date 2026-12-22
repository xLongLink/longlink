import { Dashboard } from '@xlonglink/core/layouts';
import {
    Avatar,
    Box,
    Breadcrumbs,
    ConfirmationProvider,
    Field,
    Heading,
    Input,
    Separator,
    Stack,
    Text
} from '@xlonglink/core/ui';
import { useState } from 'react';
import type { z } from 'zod';

import { ApiBoundary } from '@/components/api';
import { Home, Navigation } from '@/components/ui/navigation';
import type * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { SettingsMenu } from '@/platform/components/settings-menu';
import { useAuthenticatedUser, useUpdateUser } from '@/platform/hooks/use-user';
import { ProfileMenu } from '@/platform/profile';

import AppearanceSettings from './appearance';
import Connections from './connections';
import { userNavigation } from './navigation';
import OrganizationManagement from './organization-management';

/** Renders account metadata and resets drafts when the authenticated identity changes. */
export default function Settings() {
    const user = useAuthenticatedUser();

    return (
        <Dashboard
            sidebarHeader={<Home href="/user/organizations" />}
            navigation={<Navigation tabs={userNavigation} />}
            sidebarFooter={<ProfileMenu />}
            breadcrumb={<Breadcrumbs items={[{ label: 'Settings' }]} />}
        >
            <title>Account Settings | LongLink</title>
            <Stack fill container={1056} gap={0} padding={2}>
                <SettingsPage key={user.id} user={user} />
            </Stack>
        </Dashboard>
    );
}

function useAccountSettings(user: z.output<typeof schemas.zCurrentUser>) {
    const [name, setName] = useState(user.name);
    const userUpdate = useUpdateUser();

    /** Saves the validated account name and refreshes the profile. */
    function saveAccount() {
        if (userUpdate.isPending || !name.trim() || name.trim() === user.name) return;

        userUpdate.mutate({ name: name.trim() }, { onSuccess: (updatedUser) => setName(updatedUser.name) });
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
                        onChange={setName}
                        onBlur={saveAccount}
                    />
                </Field>
            </Stack>
            <AppearanceSettings />
        </Stack>
    );
    return { account, name };
}

/** Edits the authenticated profile and manages owned organizations. */
function SettingsPage({ user }: { user: z.output<typeof schemas.zCurrentUser> }) {
    const { account, name } = useAccountSettings(user);
    return (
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
                                <ConfirmationProvider>
                                    <Connections />
                                </ConfirmationProvider>
                            </ApiBoundary>
                        )
                    }
                ]}
            />
        </Stack>
    );
}

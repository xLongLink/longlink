import type { z } from 'zod';
import { useState } from 'react';
import Connections from './connections';
import { useLocation } from 'react-router';
import AppearanceSettings from './appearance';
import { ApiBoundary } from '@/components/api';
import { Plug, UserRound, Building2 } from 'lucide-react';
import OrganizationManagement from './organization-management';
import type * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { SettingsLayout, SettingsLink } from '@/platform/layouts/settings';
import { useUpdateUser, useAuthenticatedUser } from '@/platform/hooks/use-user';
import { Field, Text, Stack, Avatar, Heading, Input, ConfirmationProvider, Separator } from '@xlonglink/core/ui';

/** Renders account metadata and resets drafts when the authenticated identity changes. */
export default function Settings() {
    const user = useAuthenticatedUser();

    return (
        <>
            <title>Account Settings | LongLink</title>
            <SettingsPage key={user.id} user={user} />
        </>
    );
}

/** Edits the authenticated profile and manages owned organizations. */
function SettingsPage({ user }: { user: z.output<typeof schemas.zCurrentUser> }) {
    const [name, setName] = useState(user.name);
    const userUpdate = useUpdateUser();
    const location = useLocation();

    // Unknown fragments select Account without loading other settings.
    let section;
    if (location.hash === '#organizations') {
        section = 'organizations';
    } else if (location.hash === '#connections') {
        section = 'connections';
    } else {
        section = 'account';
    }

    /** Saves the validated account name and refreshes the profile. */
    function saveAccount() {
        if (userUpdate.isPending || !name.trim() || name.trim() === user.name) return;

        userUpdate.mutate({ name: name.trim() }, { onSuccess: (updatedUser) => setName(updatedUser.name) });
    }

    // Keep account editing independent of organization loading and failures.
    let content;
    if (section === 'organizations') {
        content = (
            <ApiBoundary>
                <OrganizationManagement presentation="settings" />
            </ApiBoundary>
        );
    } else if (section === 'connections') {
        content = (
            <ApiBoundary>
                <ConfirmationProvider>
                    <Connections />
                </ConfirmationProvider>
            </ApiBoundary>
        );
    } else {
        content = (
            <Stack gap={8}>
                <Stack gap={4}>
                    <div className="flex flex-col justify-end min-h-8">
                        <Heading level={2} trim>
                            Account
                        </Heading>
                    </div>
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
    }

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
            <SettingsLayout
                navigation={
                    <>
                        <SettingsLink active={section} id="account">
                            <UserRound className="size-4" aria-hidden="true" />
                            Account
                        </SettingsLink>
                        <SettingsLink active={section} id="organizations">
                            <Building2 className="size-4" aria-hidden="true" />
                            Organizations
                        </SettingsLink>
                        <SettingsLink active={section} id="connections">
                            <Plug className="size-4" aria-hidden="true" />
                            Connected apps
                        </SettingsLink>
                    </>
                }
            >
                {content}
            </SettingsLayout>
        </Stack>
    );
}

import { Avatar, Box, Field, Heading, Input, Separator, Stack, Text } from '@xlonglink/core/ui';
import { useState } from 'react';
import { Navigate, useLocation } from 'react-router';

import { ApiBoundary } from '@/components/api';
import { useAuthenticatedUser, useUpdateUser } from '@/platform/hooks/use-user';
import AppearanceSettings from '@/platform/routes/user/appearance';
import Connections from '@/platform/routes/user/connections';

export default function Settings() {
    const { hash, search } = useLocation();
    if (hash === '#organizations') return <Navigate replace to={{ pathname: '/editor/user/organizations', search }} />;
    return (
        <main data-editor-settings="">
            <title>Account Settings | LongLink</title>
            {hash === '#connections' ? (
                <ApiBoundary>
                    <Connections />
                </ApiBoundary>
            ) : (
                <Account />
            )}
        </main>
    );
}

function Account() {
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
}

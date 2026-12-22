import { Card, Heading, Stack, Text } from '@xlonglink/core/ui';
import { useContext } from 'react';

import { ThemePreview } from '@/components/svg/theme-preview';
import { AppearanceContext } from '@/lib/hooks/use-appearance';
import { useUpdateUser } from '@/platform/hooks/use-user';

/** Previews and saves personal appearance without changing any Solution configuration. */
export default function AppearanceSettings() {
    const appearance = useContext(AppearanceContext);
    const userUpdate = useUpdateUser();

    return (
        <Stack gap={6}>
            <Stack gap={3} role="group" aria-label="Theme">
                <Heading level={3} size={4}>
                    Theme
                </Heading>
                <Stack direction="horizontal" wrap="wrap" gap={3}>
                    {(
                        [
                            { value: 'system', label: 'System' },
                            { value: 'light', label: 'Light' },
                            { value: 'dark', label: 'Dark' }
                        ] as const
                    ).map(({ value, label }) => (
                        <Card
                            key={value}
                            label={label}
                            size="sm"
                            selected={appearance.theme === value}
                            disabled={userUpdate.isPending}
                            onSelectedChange={(selected) => {
                                if (selected) userUpdate.mutate({ theme: value });
                            }}
                        >
                            <Stack gap={2}>
                                <Text>{label}</Text>
                                <ThemePreview theme={value} />
                            </Stack>
                        </Card>
                    ))}
                </Stack>
            </Stack>
            {userUpdate.isPending && (
                <Text role="status" size="xs" tone="muted">
                    Saving theme…
                </Text>
            )}
        </Stack>
    );
}

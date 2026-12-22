import { amber, chalk } from '@xlonglink/core/brand';
import { Card, Heading, Stack, Text } from '@xlonglink/core/ui';
import { useContext } from 'react';

import { AppearanceContext } from '@/lib/hooks/use-appearance';
import { SketchDefs } from '@/platform/components/sketch-cards';
import { useUpdateUser } from '@/platform/hooks/use-user';

const darkPaper = '#181819';

function DashboardSketch({ dark = false }: { dark?: boolean }) {
    return (
        <g
            transform="rotate(-5 90 60)"
            stroke={dark ? chalk : darkPaper}
            strokeWidth="2"
            strokeLinecap="round"
            fill="none"
            filter="url(#chalk)"
        >
            <path d="M24 22H160V106H24Z" fill="url(#graphite)" />
            <path d="M19 17H155V101H19Z" fill={dark ? darkPaper : chalk} />
            <path d="M19 35H155M29 26h1m7 0h1m7 0h1M47 35V101" />
            <path d="M28 48H38M28 58H35M28 68H38M60 85H91M106 85H139" opacity=".7" />
            <path d="M60 72L80 58 97 66 119 50 138 55" stroke={amber} strokeWidth="3.5" />
        </g>
    );
}

function ThemePreview({ theme }: { theme: 'light' | 'dark' | 'system' }) {
    return (
        <svg aria-hidden="true" viewBox="0 0 180 120" className="w-40 max-w-full rounded-md">
            <rect width="180" height="120" fill={chalk} />
            {theme !== 'dark' && <DashboardSketch />}
            {theme !== 'light' && (
                <g clipPath={theme === 'system' ? 'polygon(65% 0,100% 0,100% 100%,35% 100%)' : undefined}>
                    <rect width="180" height="120" fill={darkPaper} />
                    <DashboardSketch dark />
                </g>
            )}
        </svg>
    );
}

/** Previews and saves personal appearance without changing any Solution configuration. */
export default function AppearanceSettings() {
    const appearance = useContext(AppearanceContext);
    const userUpdate = useUpdateUser();

    return (
        <Stack gap={6}>
            <SketchDefs />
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

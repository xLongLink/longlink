import type { ReactNode } from 'react';
import { Link } from '@/components/ui/link';
import { Box, Icon, Text, Stack, Heading } from '@xlonglink/core/ui';

export const authButton = { variant: 'outline', 'data-theme': 'light' } as const;

/** Renders the shared standalone account page frame. */
export function AuthLayout({
    children,
    description = '',
    title = 'Welcome to LongLink'
}: {
    children: ReactNode;
    description?: string;
    title?: string | null;
}) {
    return (
        <Box minHeight="var(--surface-content-height)" align="center" justify="center">
            <Box width="100%" maxWidth="24rem">
                <Stack gap={description ? 4 : 2} paddingInline={4} paddingBlock={8}>
                    {title !== null && (
                        <Stack gap={1}>
                            <Heading level={1} size={description ? 1 : 3} align="center">
                                {title}
                            </Heading>
                            {description && (
                                <Text as="p" size="sm" weight="normal" tone="muted" align="center">
                                    {description}
                                </Text>
                            )}
                        </Stack>
                    )}
                    {children}
                </Stack>
            </Box>
        </Box>
    );
}

export function PasswordConfirmation({ children }: { children: string }) {
    return (
        <Stack gap={4}>
            <Stack direction="horizontal" gap={2} align="start">
                <Icon icon="circle-check" tone="success" aria-hidden />
                <Text as="p" role="status" aria-atomic="true" size="sm">
                    {children}
                </Text>
            </Stack>
            <Link href="/login" {...authButton}>
                Back to sign in
            </Link>
        </Stack>
    );
}

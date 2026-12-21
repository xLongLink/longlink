import type { ReactNode } from 'react';
import { Icon, Link, Text, Stack, Heading } from '@xlonglink/core/ui';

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
        <Stack fill container="sm" justify="center" gap={description ? 4 : 2} paddingInline={4} paddingBlock={8}>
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
            <Link href="/login" variant="primary">
                Back to sign in
            </Link>
        </Stack>
    );
}

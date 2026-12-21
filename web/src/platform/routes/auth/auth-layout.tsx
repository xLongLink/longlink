import type { ReactNode } from 'react';
import { Link } from '@/components/ui/link';
import { Box, Icon, Text, Stack, Heading } from '@xlonglink/core/ui';

/** Renders the shared standalone account page frame. */
export function AuthLayout({
    children,
    description = '',
    title = 'Welcome to LongLink'
}: {
    children: ReactNode;
    description?: string;
    title?: string;
}) {
    return (
        <Box minHeight="var(--surface-content-height)" align="center" justify="center">
            <div className="w-full max-w-96 min-w-0 wrap-anywhere">
                <Stack gap={description ? 4 : 2} paddingInline={4} paddingBlock={8}>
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
                    {children}
                </Stack>
            </div>
        </Box>
    );
}

export function PasswordConfirmation({ children }: { children: string }) {
    return (
        <Stack gap={4}>
            <div className="native-auth-banner rounded-xl bg-success/10 text-success-foreground forced-colors:outline">
                <Stack direction="horizontal" gap={2} align="start" paddingInline={4} paddingBlock={3}>
                    <Icon icon="circle-check" />
                    <Text as="p" role="status" aria-atomic="true" size="sm" weight="semibold">
                        {children}
                    </Text>
                </Stack>
            </div>
            <Link href="/login" variant="primary">
                Back to sign in
            </Link>
        </Stack>
    );
}

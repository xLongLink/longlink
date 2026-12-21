import type { ReactNode } from 'react';
import { Box, Empty, Stack, Spinner } from '@xlonglink/core/ui';

/** Renders a full-page loading indicator. */
export function PageLoading({ label, fullscreen = false }: { label?: string; fullscreen?: boolean }) {
    const spinner = <Spinner label={label} />;
    if (fullscreen) {
        return (
            <Box minHeight="100dvh" align="center" justify="center">
                {spinner}
            </Box>
        );
    }
    return (
        <Stack fill align="center" justify="center">
            {spinner}
        </Stack>
    );
}

/** Renders a full-page unavailable state. */
export function PageError({
    description,
    title,
    children
}: {
    description?: string;
    title: string;
    children?: ReactNode;
}) {
    return (
        <Box minHeight="70dvh" align="center" justify="center" role="status" aria-atomic="true">
            <Empty title={<h1>{title}</h1>} description={description}>
                {children}
            </Empty>
        </Box>
    );
}

import { DashboardLoading } from '@xlonglink/core/layouts';
import { Box, Empty } from '@xlonglink/core/ui';
import type { ReactNode } from 'react';

/** Renders a full-page loading indicator. */
export function PageLoading({ label }: { label?: string }) {
    return (
        <Box minHeight="100dvh" align="center" justify="center">
            <DashboardLoading label={label} />
        </Box>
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

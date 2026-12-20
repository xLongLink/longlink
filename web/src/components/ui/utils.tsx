import type { ReactNode } from 'react';
import { Box, Empty, Spinner } from '@xlonglink/core/ui';

export function LoadingStatus({ pending }: { pending: boolean }) {
    return (
        <span role="status" className="sr-only">
            {pending ? 'Loading' : ''}
        </span>
    );
}

/** Renders a full-page loading indicator. */
export function PageLoading({ label }: { label?: string }) {
    return (
        <Box minHeight="var(--page-content-height, var(--surface-content-height, 100dvh))" center>
            <Spinner label={label} />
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
        <Box minHeight="70dvh" center role="status" aria-atomic="true">
            <Empty title={<h1>{title}</h1>} description={description}>
                {children}
            </Empty>
        </Box>
    );
}

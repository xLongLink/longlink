import type { ReactNode } from 'react';
import { Empty, Spinner } from '@xlonglink/core/ui';

/** Renders a full-page loading indicator. */
export function PageLoading({ label }: { label: string }) {
    return (
        <div className="flex min-h-[var(--page-content-height,var(--surface-content-height,100dvh))] min-w-0 items-center justify-center">
            <Spinner label={label} />
        </div>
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
        <div className="flex min-h-[70dvh] min-w-0 items-center justify-center" role="status" aria-atomic="true">
            <Empty title={<h1>{title}</h1>} description={description}>
                {children}
            </Empty>
        </div>
    );
}

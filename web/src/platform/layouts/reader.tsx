import { DashboardLoading, Documentation, type DocumentationProps } from '@xlonglink/core/layouts';
import { Box } from '@xlonglink/core/ui';
import { Suspense } from 'react';

import { Navbar } from '@/components/ui/navbar';

const loading = (
    <Box minHeight="calc(100dvh - var(--header-height))" align="center" justify="center" paddingBlock={8}>
        <DashboardLoading />
    </Box>
);

export function Reader({
    children = loading,
    ...props
}: Pick<DocumentationProps, 'navigation' | 'currentPath' | 'updated' | 'edit'> & { children?: React.ReactNode }) {
    return (
        <Documentation {...props} renderHeader={(controls) => <Navbar bordered={false} controls={controls} />}>
            <Suspense fallback={loading}>{children}</Suspense>
        </Documentation>
    );
}

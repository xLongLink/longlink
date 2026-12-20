import { Suspense } from 'react';
import { Link } from 'react-router';
import { Navbar } from '@/components/ui/navbar';
import { Box, Spinner } from '@xlonglink/core/ui';
import { DocsLayout, type DocsLayoutProps } from '@xlonglink/core/docs';

const loading = (
    <Box minHeight="calc(100dvh - var(--header-height))" justify="center" paddingBlock={8}>
        <Spinner />
    </Box>
);

export function Reader({
    children = loading,
    ...props
}: Pick<DocsLayoutProps, 'navigation' | 'currentPath' | 'updated' | 'edit'> & { children?: React.ReactNode }) {
    return (
        <DocsLayout
            {...props}
            link={Link}
            renderHeader={(controls) => <Navbar maxWidth="100%" bordered={false} controls={controls} />}
        >
            <Suspense fallback={loading}>{children}</Suspense>
        </DocsLayout>
    );
}

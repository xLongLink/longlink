import { Suspense } from 'react';
import { Link } from 'react-router';
import { Navbar } from '@/components/ui/navbar';
import { Box, Spinner } from '@xlonglink/core/ui';
import { Documentation, type DocumentationProps } from '@xlonglink/core/layouts';

const loading = (
    <Box minHeight="calc(100dvh - var(--header-height))" justify="center" paddingBlock={8}>
        <Spinner />
    </Box>
);

export function Reader({
    children = loading,
    ...props
}: Pick<DocumentationProps, 'navigation' | 'currentPath' | 'updated' | 'edit'> & { children?: React.ReactNode }) {
    return (
        <Documentation
            {...props}
            link={Link}
            renderHeader={(controls) => <Navbar bordered={false} controls={controls} />}
        >
            <Suspense fallback={loading}>{children}</Suspense>
        </Documentation>
    );
}

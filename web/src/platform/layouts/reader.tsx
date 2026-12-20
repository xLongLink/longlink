import { Suspense } from 'react';
import { Link } from 'react-router';
import { Spinner } from '@xlonglink/core/ui';
import { Navbar } from '@/components/ui/navbar';
import { DocsLayout, type DocsLayoutProps } from '@xlonglink/core/docs';

const loading = (
    <div className="flex min-h-[calc(100dvh-var(--header-height))] justify-center pt-8">
        <Spinner label="Loading" />
    </div>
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
            className="[&_.reader>nav]:py-4 [&_.reader>nav_a]:px-3 [&_.reader>nav_a]:min-h-9 [&_.reader>nav_a:hover]:bg-muted [&_.reader>nav_a:hover]:text-foreground [&_.reader>nav_a[aria-current]]:bg-primary/10 [&_.reader>nav_a[aria-current]]:text-primary"
        >
            <Suspense fallback={loading}>{children}</Suspense>
        </DocsLayout>
    );
}

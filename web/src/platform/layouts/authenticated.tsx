import { CardLayout } from '@xlonglink/core/layouts';
import { Button, Link, SidebarProvider } from '@xlonglink/core/ui';
import type { ReactNode } from 'react';
import { Navigate, Outlet } from 'react-router';

import { Home } from '@/components/ui/navigation';
import { PageError } from '@/components/ui/utils';
import { ApiError } from '@/lib/api';
import { useCurrentUser } from '@/platform/hooks/use-user';

/** Guards all nested Platform routes behind the shared authentication UI. */
export default function AuthenticatedLayout() {
    const { data: user, isLoading, isFetching, error, refetch } = useCurrentUser();
    let content: ReactNode = (
        <SidebarProvider key={user?.id}>
            <Outlet />
        </SidebarProvider>
    );

    // Wait for profile loading before deciding access.
    if (isLoading) {
        content = (
            <>
                <title>LongLink</title>
                <CardLayout loading="Loading account" />
            </>
        );
    } else if (error && !(error instanceof ApiError && error.status === 401)) {
        // Keep authenticated users from seeing a sign-in prompt during profile API failures.
        content = (
            <CardLayout
                sidebarHeader={<Home />}
                sidebarFooter={
                    <Link href="/docs/" isExternalLink>
                        Documentation
                    </Link>
                }
            >
                <title>Unable to Load Account | LongLink</title>
                <PageError title="Unable to load your account.">
                    <Button
                        type="button"
                        variant="primary"
                        disabled={isFetching}
                        focusableWhenDisabled
                        aria-busy={isFetching}
                        onClick={() => {
                            void refetch({ cancelRefetch: false });
                        }}
                    >
                        Retry
                    </Button>
                </PageError>
            </CardLayout>
        );
    } else if (!user) {
        // Keep protected routes focused on authenticated application content.
        content = (
            <>
                <title>LongLink</title>
                <Navigate replace to="/login" />
            </>
        );
    }

    return (
        <>
            <meta name="robots" content="noindex, nofollow" />
            {content}
        </>
    );
}

import { Dashboard } from '@xlonglink/core/layouts';
import { Button, Link } from '@xlonglink/core/ui';
import { type ReactNode, useRef } from 'react';
import { Navigate, Outlet } from 'react-router';

import { Home, SidebarPreference } from '@/components/ui/navigation';
import { PageError } from '@/components/ui/utils';
import { ApiError } from '@/lib/api';
import { useCurrentUser } from '@/platform/hooks/use-user';

/** Guards all nested Platform routes behind the shared authentication UI. */
export default function AuthenticatedLayout() {
    const { data: user, isLoading, isFetching, error, refetch } = useCurrentUser();
    const sidebarOpen = useRef(true);
    let content: ReactNode = (
        <SidebarPreference value={sidebarOpen}>
            <Outlet key={user?.id} />
        </SidebarPreference>
    );

    // Wait for profile loading before deciding access.
    if (isLoading) {
        content = (
            <>
                <title>LongLink</title>
                <Dashboard loading="Loading account" />
            </>
        );
    } else if (error && !(error instanceof ApiError && error.status === 401)) {
        // Keep authenticated users from seeing a sign-in prompt during profile API failures.
        content = (
            <Dashboard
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
            </Dashboard>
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

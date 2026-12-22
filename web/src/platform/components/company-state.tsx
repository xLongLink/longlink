import { Button, Heading, Link, Stack } from '@xlonglink/core/ui';
import { isRouteErrorResponse, useLocation, useRevalidator, useRouteError } from 'react-router';

import NotFoundLayout from '@/components/layouts/not-found';
import { ApiError } from '@/lib/api';

/** Keeps company route loading within the public site layout. */
export function CompanyLoading() {
    const { pathname } = useLocation();
    const Root = pathname.startsWith('/explore/') ? 'div' : 'main';

    return (
        <Stack as={Root} container={Root === 'div' ? '5xl' : undefined} role="status">
            Loading companies…
        </Stack>
    );
}

/** Offers recovery without exposing upstream errors. */
export function CompanyErrorBoundary() {
    const error = useRouteError();
    const revalidator = useRevalidator();
    const { pathname } = useLocation();
    const Root = pathname.startsWith('/explore/') ? 'div' : 'main';
    const notFound = error instanceof ApiError && error.status === 404;

    if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundLayout />;

    return (
        <Stack as={Root} container={Root === 'div' ? '5xl' : undefined} align="start" gap={6}>
            <title>{notFound ? 'Company not found | LongLink' : 'Companies unavailable | LongLink'}</title>
            <meta name="robots" content="noindex" />
            <Heading level={1} size={2}>
                {notFound ? 'Company not found' : 'Unable to load companies'}
            </Heading>
            {notFound ? (
                <Link href="/explore/companies/">All companies</Link>
            ) : (
                <Button
                    variant="outline"
                    disabled={revalidator.state !== 'idle'}
                    onClick={() => {
                        void revalidator.revalidate();
                    }}
                >
                    Retry
                </Button>
            )}
        </Stack>
    );
}

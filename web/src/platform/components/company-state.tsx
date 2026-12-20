import { ApiError } from '@/lib/api';
import NotFoundLayout from '@/components/layouts/not-found';
import { Button, Heading, Stack } from '@xlonglink/core/ui';
import { isRouteErrorResponse, Link, useLocation, useRevalidator, useRouteError } from 'react-router';

/** Keeps company route loading within the public site layout. */
export function CompanyLoading() {
    const { pathname } = useLocation();
    const Root = pathname.startsWith('/explore/') ? 'div' : 'main';

    return (
        <Stack as={Root} container="5xl" role="status">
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
        <Stack as={Root} container="5xl" align="start" gap={6}>
            <title>{notFound ? 'Company not found | LongLink' : 'Companies unavailable | LongLink'}</title>
            <meta name="robots" content="noindex" />
            <Heading level={1} size={2}>
                {notFound ? 'Company not found' : 'Unable to load companies'}
            </Heading>
            {notFound ? (
                <Link to="/explore/companies/" className="underline underline-offset-4">
                    All companies
                </Link>
            ) : (
                <Button
                    variant="outline"
                    disabled={revalidator.state !== 'idle'}
                    onClick={() => void revalidator.revalidate()}
                >
                    Retry
                </Button>
            )}
        </Stack>
    );
}

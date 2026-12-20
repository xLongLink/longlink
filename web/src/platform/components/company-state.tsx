import { ApiError } from '@/lib/api';
import { Button, Heading } from '@xlonglink/core/ui';
import NotFoundLayout from '@/components/layouts/not-found';
import { isRouteErrorResponse, Link, useLocation, useRevalidator, useRouteError } from 'react-router';

/** Keeps company route loading within the public site layout. */
export function CompanyLoading() {
    const { pathname } = useLocation();
    const Root = pathname.startsWith('/explore/') ? 'div' : 'main';

    return (
        <Root className="mx-auto w-full max-w-5xl px-6 py-12" role="status">
            Loading companies…
        </Root>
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
        <Root className="mx-auto flex w-full max-w-5xl flex-col items-start gap-6 px-6 py-12">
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
        </Root>
    );
}

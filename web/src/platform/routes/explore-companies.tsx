import { api } from '@/lib/api';
import { useEffect, useRef } from 'react';
import type { LoaderFunctionArgs } from 'react-router';
import { zCompanyPage } from '@/lib/generated/platform-api-v1/zod.gen';
import { Field, Avatar, Pagination, Input, Button } from '@xlonglink/core/ui';
import { Form, Link, useLoaderData, useLocation, useNavigation, useSearchParams, useSubmit } from 'react-router';

export {
    CompanyErrorBoundary as ErrorBoundary,
    CompanyLoading as HydrateFallback
} from '@/platform/components/company-state';

/** Loads public search results with navigation cancellation. */
export async function loader({ request }: LoaderFunctionArgs) {
    const search = new URL(request.url).searchParams;
    const q = (search.get('q') ?? '').trim();
    const requestedPage = Number(search.get('page') ?? 1);
    const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
    const payload = await api
        .get('/api/v1/companies', { searchParams: { q, page, page_size: 25 }, signal: request.signal })
        .json<unknown>();

    return { ...zCompanyPage.parse(payload), q };
}

/** Lists companies with URL-backed search and pagination. */
export default function ExploreCompanies() {
    const data = useLoaderData<typeof loader>();
    const location = useLocation();
    const navigation = useNavigation();
    const submit = useSubmit();
    const [, setSearchParams] = useSearchParams();
    const searchInput = useRef<HTMLInputElement>(null);
    const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const submittedQuery = useRef<string | null>(null);

    useEffect(() => {
        return () => clearTimeout(searchTimer.current);
    }, []);

    useEffect(() => {
        if (!navigation.location) return;
        const query = new URLSearchParams(navigation.location.search).get('q')?.trim() ?? '';
        if (navigation.location.pathname === location.pathname && query === submittedQuery.current) return;

        clearTimeout(searchTimer.current);
        submittedQuery.current = null;
    }, [location.pathname, navigation.location]);

    useEffect(() => {
        if (searchInput.current && submittedQuery.current !== data.q) {
            searchInput.current.value = data.q;
        }
        submittedQuery.current = null;
        // oxlint-disable-next-line react-hooks/exhaustive-effect-dependencies -- History entries can change while the query stays the same.
    }, [data.q, location.key]);

    return (
        <section
            className="mx-auto flex w-full min-w-0 max-w-5xl flex-col gap-8 p-6"
            aria-label="Companies"
            aria-busy={navigation.state !== 'idle'}
        >
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Companies</h1>
            <Form
                method="get"
                role="search"
                className="flex gap-3"
                onSubmit={() => {
                    clearTimeout(searchTimer.current);
                    submittedQuery.current = searchInput.current?.value.trim() ?? '';
                }}
            >
                <div className="min-w-0 flex-1">
                    <Field name="q">
                        <Input
                            ref={searchInput}
                            type="search"
                            maxLength={200}
                            aria-label="Search companies"
                            placeholder="Search companies"
                            defaultValue={data.q}
                            onChange={() => {
                                clearTimeout(searchTimer.current);
                                const form = searchInput.current?.form;
                                if (!form) return;

                                searchTimer.current = setTimeout(() => {
                                    submittedQuery.current = searchInput.current?.value.trim() ?? '';
                                    submit(form, { replace: true }).catch((error: unknown) => {
                                        if (error instanceof Error && error.name === 'AbortError') return;
                                        console.error('Company search failed', error);
                                    });
                                }, 250);
                            }}
                        />
                    </Field>
                </div>
                <Button type="submit">Search</Button>
            </Form>
            <div>
                {data.items.length > 0 ? (
                    <table className="w-full table-fixed border-y border-border text-left text-sm">
                        <tbody className="divide-y divide-border">
                            {data.items.map((company) => (
                                <tr key={company.id} className="hover:bg-muted/50">
                                    <td className="px-2 py-2">
                                        <div className="flex min-w-0 items-center gap-2">
                                            <Avatar
                                                src={company.logo}
                                                name={company.name}
                                                shape="rounded"
                                                size="lg"

                                                aria-hidden
                                            />
                                            <div className="min-w-0">
                                                <Link
                                                    to={`/ch/${encodeURIComponent(company.slug)}`}
                                                    className="block truncate hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                                                >
                                                    {company.name}
                                                </Link>
                                                {(company.canton || company.sector || company.website) && (
                                                    <div className="mt-0.5 flex min-w-0 items-center gap-1 text-muted-foreground">
                                                        {company.canton && <span>{company.canton}</span>}
                                                        {company.canton && company.sector && <span aria-hidden>·</span>}
                                                        {company.sector && (
                                                            <span className="truncate">{company.sector}</span>
                                                        )}
                                                        {(company.canton || company.sector) && company.website && (
                                                            <span aria-hidden>·</span>
                                                        )}
                                                        {company.website && (
                                                            <a
                                                                href={company.website}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className="truncate hover:underline"
                                                            >
                                                                {new URL(company.website).hostname}
                                                            </a>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                ) : (
                    <p className="py-6">No companies found.</p>
                )}
            </div>
            {data.total > data.page_size && (
                <Pagination
                    page={data.page}
                    pageSize={data.page_size}
                    totalItems={data.total}
                    onPageChange={(page) => setSearchParams({ ...(data.q ? { q: data.q } : {}), page: String(page) })}
                />
            )}
        </section>
    );
}

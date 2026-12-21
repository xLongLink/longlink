import { api } from '@/lib/api';
import { useEffect, useRef } from 'react';
import { useApiError } from '@/lib/errors';
import type { LoaderFunctionArgs } from 'react-router';
import { zCompanyPage } from '@/lib/generated/platform-api-v1/zod.gen';
import { Stack, Box, Text, Field, Avatar, Pagination, Input, Button, Heading, Item } from '@xlonglink/core/ui';
import { Form, Link, useLoaderData, useLocation, useNavigation, useSearchParams, useSubmit } from 'react-router';

export {
    CompanyErrorBoundary as ErrorBoundary,
    CompanyLoading as HydrateFallback
} from '@/platform/components/company-state';

function companySearch(page: number, query?: string) {
    const params = new URLSearchParams();
    if (query !== undefined) params.set('q', query);
    params.set('page', String(page));
    return params;
}

/** Loads public search results with navigation cancellation. */
export async function loader({ request }: LoaderFunctionArgs) {
    const search = new URL(request.url).searchParams;
    const query = (search.get('q') ?? '').trim();
    const requestedPage = Number(search.get('page') ?? 1);
    const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
    const searchParams = companySearch(page, query);
    searchParams.set('page_size', '25');
    const payload = await api.get('/api/v1/companies', { searchParams, signal: request.signal }).json<unknown>();

    return { ...zCompanyPage.parse(payload), query };
}

function useSearchSubmission() {
    const submit = useSubmit();
    const reportError = useApiError();
    return async (form: HTMLFormElement) => {
        try {
            await submit(form, { replace: true });
        } catch (error) {
            if (error instanceof Error && error.name === 'AbortError') return;
            reportError(error);
        }
    };
}

function searchQuery(location: { search: string }) {
    return new URLSearchParams(location.search).get('q')?.trim() ?? '';
}

function useCompanySearch() {
    const location = useLocation();
    const navigation = useNavigation();
    const searchInput = useRef<HTMLInputElement>(null);
    const searchTimerRef = useRef(0);
    const submittedQueryRef = useRef<string | null>(null);

    useEffect(() => () => clearTimeout(searchTimerRef.current), []);

    useEffect(() => {
        if (!navigation.location) return;
        const query = searchQuery(navigation.location);
        if (navigation.location.pathname === location.pathname && query === submittedQueryRef.current) return;

        clearTimeout(searchTimerRef.current);
        submittedQueryRef.current = null;
    }, [location.pathname, navigation.location]);

    useEffect(() => {
        const query = searchQuery(location);
        if (searchInput.current && submittedQueryRef.current !== query) {
            searchInput.current.value = query;
        }
        submittedQueryRef.current = null;
    }, [location]);
    return { searchInput, searchTimerRef, submittedQueryRef };
}

function CompanySearch({ query }: { query: string }) {
    const { searchInput, searchTimerRef, submittedQueryRef } = useCompanySearch();
    const search = useSearchSubmission();
    function prepareSearch() {
        clearTimeout(searchTimerRef.current);
        submittedQueryRef.current = searchInput.current?.value.trim() ?? '';
    }
    return (
        <Form method="get" role="search" onSubmit={prepareSearch}>
            <Stack direction="horizontal" adaptive>
                <Item size="fill">
                    <Field name="q">
                        <Input
                            ref={searchInput}
                            type="search"
                            maxLength={200}
                            aria-label="Search companies"
                            placeholder="Search companies"
                            defaultValue={query}
                            onChange={() => {
                                clearTimeout(searchTimerRef.current);
                                const form = searchInput.current?.form;
                                if (!form) return;

                                searchTimerRef.current = window.setTimeout(() => {
                                    prepareSearch();
                                    void search(form);
                                }, 250);
                            }}
                        />
                    </Field>
                </Item>
                <Button type="submit">Search</Button>
            </Stack>
        </Form>
    );
}

type Company = Awaited<ReturnType<typeof loader>>['items'][number];

function CompanyResult({ company }: { company: Company }) {
    const canton = company.canton ?? '';
    const sector = company.sector ?? '';
    const website = company.website ?? '';
    return (
        <li className="hover:bg-muted/50">
            <Stack direction="horizontal" align="center" gap={2} padding={2}>
                <Avatar src={company.logo} name={company.name} shape="rounded" size="lg" aria-hidden />
                <Box>
                    <Link
                        to={`/ch/${encodeURIComponent(company.slug)}`}
                        className="block truncate hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                        {company.name}
                    </Link>
                    {(canton || sector || website) && (
                        <div className="mt-0.5 flex min-w-0 items-center gap-1 text-muted-foreground">
                            {canton && <span>{canton}</span>}
                            {canton && sector && <span aria-hidden>·</span>}
                            {sector && <Text maxLines={1}>{sector}</Text>}
                            {(canton || sector) && website && <span aria-hidden>·</span>}
                            {website && (
                                <a
                                    href={website}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="truncate hover:underline"
                                >
                                    {new URL(website).hostname}
                                </a>
                            )}
                        </div>
                    )}
                </Box>
            </Stack>
        </li>
    );
}

/** Lists companies with URL-backed search and pagination. */
export default function ExploreCompanies() {
    const data = useLoaderData<typeof loader>();
    const navigation = useNavigation();
    const [, setSearchParams] = useSearchParams();
    return (
        <Stack as="section" container="5xl" gap={8} aria-label="Companies" aria-busy={navigation.state !== 'idle'}>
            <Heading level={1}>Companies</Heading>
            <CompanySearch query={data.query} />
            <div>
                {data.items.length > 0 ? (
                    <ul aria-label="Companies" className="divide-y border-y text-sm">
                        {data.items.map((company) => (
                            <CompanyResult key={company.id} company={company} />
                        ))}
                    </ul>
                ) : (
                    <Box paddingBlock={6}>
                        <Text as="p">No companies found.</Text>
                    </Box>
                )}
            </div>
            {data.total > data.page_size && (
                <Pagination
                    page={data.page}
                    pageSize={data.page_size}
                    totalItems={data.total}
                    onPageChange={(page) => setSearchParams(companySearch(page, data.query || undefined))}
                />
            )}
        </Stack>
    );
}

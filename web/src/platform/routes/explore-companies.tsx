import { api } from '@/lib/api';
import { useEffect, useRef } from 'react';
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

/** Lists companies with URL-backed search and pagination. */
export default function ExploreCompanies() {
    const data = useLoaderData<typeof loader>();
    const location = useLocation();
    const navigation = useNavigation();
    const submit = useSubmit();
    const [, setSearchParams] = useSearchParams();
    const searchInput = useRef<HTMLInputElement>(null);
    const searchTimer = useRef(0);
    const submittedQuery = useRef<string | null>(null);

    async function search(form: HTMLFormElement) {
        submittedQuery.current = searchInput.current?.value.trim() ?? '';
        try {
            await submit(form, { replace: true });
        } catch (error) {
            if (error instanceof Error && error.name === 'AbortError') return;
            console.error('Company search failed', error);
        }
    }

    useEffect(() => () => clearTimeout(searchTimer.current), []);

    useEffect(() => {
        if (!navigation.location) return;
        const query = new URLSearchParams(navigation.location.search).get('q')?.trim() ?? '';
        if (navigation.location.pathname === location.pathname && query === submittedQuery.current) return;

        clearTimeout(searchTimer.current);
        submittedQuery.current = null;
    }, [location.pathname, navigation.location]);

    useEffect(() => {
        if (searchInput.current && submittedQuery.current !== data.query) {
            searchInput.current.value = data.query;
        }
        submittedQuery.current = null;
        // oxlint-disable-next-line react-hooks/exhaustive-effect-dependencies -- History entries can change while the query stays the same.
    }, [data.query, location.key]);

    return (
        <Stack as="section" container="5xl" gap={8} aria-label="Companies" aria-busy={navigation.state !== 'idle'}>
            <Heading level={1}>Companies</Heading>
            <Form
                method="get"
                role="search"
                onSubmit={() => {
                    clearTimeout(searchTimer.current);
                    submittedQuery.current = searchInput.current?.value.trim() ?? '';
                }}
            >
                <Stack direction="horizontal" adaptive>
                    <Item size="fill">
                        <Field name="q">
                            <Input
                                ref={searchInput}
                                type="search"
                                maxLength={200}
                                aria-label="Search companies"
                                placeholder="Search companies"
                                defaultValue={data.query}
                                onChange={() => {
                                    clearTimeout(searchTimer.current);
                                    const form = searchInput.current?.form;
                                    if (!form) return;

                                    searchTimer.current = window.setTimeout(() => {
                                        void search(form);
                                    }, 250);
                                }}
                            />
                        </Field>
                    </Item>
                    <Button type="submit">Search</Button>
                </Stack>
            </Form>
            <div>
                {data.items.length > 0 ? (
                    <ul aria-label="Companies" className="divide-y border-y text-sm">
                        {data.items.map((company) => {
                            const canton = company.canton ?? '';
                            const sector = company.sector ?? '';
                            const website = company.website ?? '';
                            return (
                                <li key={company.id} className="hover:bg-muted/50">
                                    <Stack direction="horizontal" align="center" gap={2} padding={2}>
                                        <Avatar
                                            src={company.logo}
                                            name={company.name}
                                            shape="rounded"
                                            size="lg"
                                            aria-hidden
                                        />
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
                        })}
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

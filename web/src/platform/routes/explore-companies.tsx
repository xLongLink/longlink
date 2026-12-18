import { api } from '@/lib/api';
import { useEffect, useRef } from 'react';
import { Input } from '@xlonglink/core/ui/input';
import { Button } from '@xlonglink/core/ui/button';
import type { ClientLoaderFunctionArgs } from 'react-router';
import { Hatch, Sketch, Stroke } from '@xlonglink/core/react';
import { Avatar } from '@xlonglink/core/views/display/avatar';
import { Pagination } from '@xlonglink/core/views/action/pagination';
import { zCompanyPage } from '@/lib/generated/platform-api-v1/zod.gen';
import { Form, Link, useLoaderData, useLocation, useNavigation, useSearchParams, useSubmit } from 'react-router';

export {
    CompanyErrorBoundary as ErrorBoundary,
    CompanyLoading as HydrateFallback
} from '@/platform/components/company-state';

/** Loads public search results with navigation cancellation. */
export async function clientLoader({ request }: ClientLoaderFunctionArgs) {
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
    const data = useLoaderData<typeof clientLoader>();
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
    }, [data.q, location.key]);

    return (
        <section
            className="mx-auto grid w-full min-w-0 max-w-5xl grid-cols-1 items-center gap-5 px-4 py-6 sm:grid-cols-2 sm:px-6 sm:py-10"
            aria-label="Companies"
            aria-busy={navigation.state !== 'idle'}
        >
            <h1 className="text-3xl font-semibold tracking-tight">Companies</h1>
            <Form
                method="get"
                role="search"
                className="flex gap-2"
                onSubmit={() => {
                    clearTimeout(searchTimer.current);
                    submittedQuery.current = searchInput.current?.value.trim() ?? '';
                }}
            >
                <Input
                    ref={searchInput}
                    type="search"
                    name="q"
                    maxLength={200}
                    aria-label="Search companies"
                    placeholder="Search companies"
                    defaultValue={data.q}
                    className="min-w-0 flex-1"
                    onChange={(event) => {
                        clearTimeout(searchTimer.current);
                        const form = event.currentTarget.form;
                        if (!form) return;

                        searchTimer.current = setTimeout(async () => {
                            submittedQuery.current = searchInput.current?.value.trim() ?? '';
                            try {
                                await submit(form, { replace: true });
                            } catch (error) {
                                if (error instanceof Error && error.name === 'AbortError') return;
                                console.error('Company search failed', error);
                            }
                        }, 250);
                    }}
                />
                <Button type="submit">Search</Button>
            </Form>
            <div className="col-span-full">
                {data.items.length ? (
                    <table className="w-full table-fixed border-y border-border text-left text-sm">
                        <tbody className="divide-y divide-border">
                            {data.items.map((company) => (
                                <tr key={company.id} className="hover:bg-muted/50 focus-within:bg-muted/50">
                                    <td className="px-3 py-3">
                                        <div className="flex min-w-0 items-center gap-3">
                                            <Avatar
                                                src={company.logo}
                                                name={company.name}
                                                shape="rounded"
                                                size="lg"
                                                className="bg-white [&_img]:object-contain"
                                                aria-hidden
                                            />
                                            <div className="min-w-0">
                                                <Link
                                                    to={`/ch/${encodeURIComponent(company.slug)}`}
                                                    className="block truncate font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                                                >
                                                    {company.name}
                                                </Link>
                                                {(company.canton || company.sector || company.website) && (
                                                    <div className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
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
                    <div className="flex flex-col items-center gap-4 border-t py-16">
                        <Sketch aria-hidden="true" viewBox="0 0 180 120" className="w-40">
                            <Hatch d="M26 96V47L49 37V96Z M78 96V22L96 32V96Z" />
                            <Stroke d="M15 96H106M49 96V22H78M57 36H68M57 49H68M57 62H68M57 75H68M96 51H118V65" />
                            <Stroke d="M142 72A21 21 0 1 1 100 72A21 21 0 1 1 142 72M109 70Q111 60 121 59" />
                            <Stroke color="amber" d="M136 88L155 107L160 102L141 83" />
                        </Sketch>
                        <p role="status" className="text-sm text-muted-foreground">
                            No companies found.
                        </p>
                    </div>
                )}
            </div>
            {data.total > data.page_size && (
                <div className="col-span-full">
                    <Pagination
                        page={data.page}
                        pageSize={data.page_size}
                        totalItems={data.total}
                        onPageChange={(page) =>
                            setSearchParams({ ...(data.q ? { q: data.q } : {}), page: String(page) })
                        }
                    />
                </div>
            )}
        </section>
    );
}

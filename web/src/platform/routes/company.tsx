import { siteUrl } from '@/site';
import { api, ApiError } from '@/lib/api';
import { Page } from '@/components/ui/page';
import { Avatar, Tabs } from '@xlonglink/core/ui';
import { Link as RegistryLink } from '@/components/ui/link';
import { zCompanyProfile } from '@/lib/generated/platform-api-v1/zod.gen';
import { Link, replace, useLoaderData, type LoaderFunctionArgs } from 'react-router';
import { ArrowLeft, ArrowUpRight, BriefcaseBusiness, Building2, MapPin, Scale } from 'lucide-react';

export {
    CompanyErrorBoundary as ErrorBoundary,
    CompanyLoading as HydrateFallback
} from '@/platform/components/company-state';

/** Resolves company slugs and replaces UID aliases with their canonical URL. */
export async function loader({ params, request }: LoaderFunctionArgs) {
    const slug = params.slug ?? '';
    let payload: unknown;
    try {
        payload = await api
            .get(`/api/v1/companies/${encodeURIComponent(slug)}`, { signal: request.signal })
            .json<unknown>();
    } catch (error) {
        if (error instanceof ApiError && error.status === 409 && slug.length <= 255) {
            const uid = slug.toUpperCase().replace(/[-.]/g, '');
            if (/^CHE[0-9]{9}$/.test(uid)) throw replace(`/explore/companies/?q=${encodeURIComponent(uid)}`);
        }
        throw error;
    }
    const company = zCompanyProfile.parse(payload);

    if (params.slug !== company.slug) throw replace(`/ch/${encodeURIComponent(company.slug)}`);

    return { company };
}

/** Presents company details without account or claiming workflows. */
export default function Company() {
    const { company } = useLoaderData<typeof loader>();
    const metadata = [
        {
            label: 'UID',
            value: company.uid,
            icon: Building2,
            href: `https://www.uid.admin.ch/Detail.aspx?uid_id=${company.uid}&lang=en`
        },
        { label: 'Sector', value: company.sector, icon: BriefcaseBusiness },
        { label: 'Legal form', value: company.legal_form, icon: Scale },
        { label: 'Canton', value: company.canton, icon: MapPin },
        { label: 'Address', value: company.address, icon: MapPin }
    ].filter((item) => item.value);
    const locations = company.locations ?? [];

    return (
        <Page
            title={`${company.name} | LongLink`}
            description={company.description || `Company and contact details for ${company.name}.`}
        >
            <link rel="canonical" href={new URL(`/ch/${encodeURIComponent(company.slug)}`, siteUrl).href} />
            <main className="mx-auto flex w-full max-w-[1032px] flex-col gap-6 px-6 py-8 sm:py-12">
                <div className="flex items-center justify-between gap-4">
                    <Link
                        to="/explore/companies/"
                        className="flex w-fit items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
                    >
                        <ArrowLeft size={16} aria-hidden />
                        Companies
                    </Link>
                    {company.registry_url && (
                        <RegistryLink
                            href={company.registry_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            variant="outline"
                        >
                            Registry
                            <ArrowUpRight size={14} aria-hidden />
                        </RegistryLink>
                    )}
                </div>
                <header className="flex items-start gap-4">
                    <Avatar
                        src={company.logo}
                        name={company.name}
                        shape="rounded"
                        size="lg"

                        aria-hidden
                    />
                    <div className="min-w-0">
                        <h1 className="text-2xl leading-8 font-semibold break-words tracking-tight sm:text-3xl sm:leading-8">
                            {company.name}
                        </h1>
                        {(company.website || company.email || company.phone) && (
                            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm break-all text-muted-foreground">
                                {company.website && (
                                    <a
                                        href={company.website}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="hover:text-foreground hover:underline underline-offset-4"
                                    >
                                        {new URL(company.website).hostname}
                                    </a>
                                )}
                                {company.email && (
                                    <a
                                        href={`mailto:${encodeURIComponent(company.email)}`}
                                        className="hover:text-foreground hover:underline underline-offset-4"
                                    >
                                        {company.email}
                                    </a>
                                )}
                                {company.phone && (
                                    <a
                                        href={`tel:${encodeURIComponent(company.phone)}`}
                                        className="hover:text-foreground hover:underline underline-offset-4"
                                    >
                                        {company.phone}
                                    </a>
                                )}
                            </div>
                        )}
                    </div>
                </header>
                <div className="grid items-start gap-8 md:grid-cols-3">
                    <div className="min-w-0 md:col-span-2">
                        <Tabs
                            key={company.id}
                            variant="line"
                            aria-label="Company details"
                            items={[
                                {
                                    value: 'description',
                                    label: 'Description',
                                    content: (
                                        <div className="flex min-w-0 flex-col gap-5 pt-3">
                                            {company.description && (
                                                <p className="leading-6 whitespace-pre-line [overflow-wrap:anywhere]">
                                                    {company.description}
                                                </p>
                                            )}
                                        </div>
                                    )
                                },
                                {
                                    value: 'sites',
                                    label: 'Sites',
                                    content: (
                                        <div className="flex min-w-0 flex-col gap-5 pt-3">
                                            <table
                                                aria-label="Company sites"
                                                className="w-full table-fixed border-y border-border text-left text-sm"
                                            >
                                                <tbody className="divide-y divide-border">
                                                    {locations.map((location) => {
                                                        let siteLabel;
                                                        if (location.kind === 'operating') {
                                                            siteLabel = 'Operating site';
                                                        } else if (location.kind === 'administrative') {
                                                            siteLabel = 'Administrative office';
                                                        } else {
                                                            siteLabel = 'Location';
                                                        }

                                                        return (
                                                            <tr
                                                                key={`${location.kind}-${location.address}-${location.email}-${location.phone}`}
                                                                className="hover:bg-muted/50"
                                                            >
                                                                <td className="px-2 py-2">
                                                                    <div className="flex min-w-0 items-center gap-2 [overflow-wrap:anywhere]">
                                                                        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                                                                            <MapPin size={16} aria-hidden />
                                                                        </span>
                                                                        <div className="flex min-w-0 flex-col items-start gap-1">
                                                                            <h2 className="text-xs text-muted-foreground">
                                                                                {siteLabel}
                                                                            </h2>
                                                                            {location.address && (
                                                                                <a
                                                                                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location.address)}`}
                                                                                    target="_blank"
                                                                                    rel="noopener noreferrer"
                                                                                    className="whitespace-pre-line hover:underline underline-offset-4"
                                                                                >
                                                                                    {location.address}
                                                                                </a>
                                                                            )}
                                                                            {location.email && (
                                                                                <a
                                                                                    href={`mailto:${encodeURIComponent(location.email)}`}
                                                                                    className="text-muted-foreground hover:text-foreground hover:underline underline-offset-4"
                                                                                >
                                                                                    {location.email}
                                                                                </a>
                                                                            )}
                                                                            {location.phone && (
                                                                                <a
                                                                                    href={`tel:${encodeURIComponent(location.phone)}`}
                                                                                    className="text-muted-foreground hover:text-foreground hover:underline underline-offset-4"
                                                                                >
                                                                                    {location.phone}
                                                                                </a>
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                </td>
                                                                <td className="w-20 px-2 py-2 align-middle">
                                                                    <div className="flex flex-col items-end gap-2 text-xs text-muted-foreground">
                                                                        {location.source_url && (
                                                                            <a
                                                                                href={location.source_url}
                                                                                target="_blank"
                                                                                rel="noopener noreferrer"
                                                                                className="inline-flex items-center gap-0.5 hover:text-foreground hover:underline underline-offset-4"
                                                                            >
                                                                                Source
                                                                                <ArrowUpRight size={12} aria-hidden />
                                                                            </a>
                                                                        )}
                                                                    </div>
                                                                </td>
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                    )
                                }
                            ]}
                        />
                    </div>
                    <aside className="flex min-w-0 flex-col gap-3" aria-label="Company information">
                        <dl className="flex flex-col gap-3">
                            {metadata.map((item) => (
                                <div key={item.label} className="flex items-start gap-3">
                                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border bg-muted/40 text-muted-foreground">
                                        <item.icon size={16} aria-hidden />
                                    </span>
                                    <div className="min-w-0">
                                        <dt className="text-xs text-muted-foreground">{item.label}</dt>
                                        <dd className="mt-0.5 text-sm whitespace-pre-line [overflow-wrap:anywhere]">
                                            {item.href ? (
                                                <a
                                                    href={item.href}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="inline-flex items-center gap-1 hover:underline underline-offset-4"
                                                >
                                                    {item.value}
                                                    <ArrowUpRight size={14} aria-hidden />
                                                </a>
                                            ) : (
                                                item.value
                                            )}
                                        </dd>
                                    </div>
                                </div>
                            ))}
                        </dl>
                    </aside>
                </div>
            </main>
        </Page>
    );
}

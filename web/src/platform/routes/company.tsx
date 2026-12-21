import { siteUrl } from '@/site';
import { ArrowLeft } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { Page } from '@/components/ui/page';
import { zCompanyProfile } from '@/lib/generated/platform-api-v1/zod.gen';
import { replace, useLoaderData, type LoaderFunctionArgs } from 'react-router';
import {
    Avatar,
    Box,
    Grid,
    Heading,
    Icon,
    Item,
    Link,
    Stack,
    Table,
    TableBody,
    TableRow,
    TableCell,
    Tabs,
    Text
} from '@xlonglink/core/ui';

export {
    CompanyErrorBoundary as ErrorBoundary,
    CompanyLoading as HydrateFallback
} from '@/platform/components/company-state';

/** Resolves company slugs and replaces UID aliases with their canonical URL. */
export async function loader({ params, request }: LoaderFunctionArgs) {
    const slug = params.slug ?? '';
    const company = await loadCompany(slug, request.signal);
    if (params.slug !== company.slug) throw replace(`/ch/${encodeURIComponent(company.slug)}`);

    return { company };
}

async function loadCompany(slug: string, signal: AbortSignal) {
    try {
        const payload = await api.get(`/api/v1/companies/${encodeURIComponent(slug)}`, { signal }).json<unknown>();
        return zCompanyProfile.parse(payload);
    } catch (error) {
        if (error instanceof ApiError && error.status === 409 && slug.length <= 255) {
            const uid = slug.toUpperCase().replaceAll(/[-.]/gu, '');
            if (/^CHE[0-9]{9}$/u.test(uid)) throw replace(`/explore/companies/?q=${encodeURIComponent(uid)}`);
        }
        throw error;
    }
}

type Profile = Awaited<ReturnType<typeof loadCompany>>;
type Site = NonNullable<Profile['locations']>[number];

function ContactLinks({ contact }: { contact: Pick<Profile, 'email' | 'phone'> }) {
    const email = contact.email ?? '';
    const phone = contact.phone ?? '';
    return (
        <>
            {email && (
                <Link tone="muted" href={`mailto:${encodeURIComponent(email)}`}>
                    {email}
                </Link>
            )}
            {phone && (
                <Link tone="muted" href={`tel:${encodeURIComponent(phone)}`}>
                    {phone}
                </Link>
            )}
        </>
    );
}

function SiteAddress({ location }: { location: Site }) {
    const address = location.address ?? '';
    let siteLabel = 'Location';
    if (location.kind === 'operating') {
        siteLabel = 'Operating site';
    } else if (location.kind === 'administrative') {
        siteLabel = 'Administrative office';
    }
    return (
        <Stack align="start" gap={1}>
            <h2>
                <Text size="xs" tone="muted">
                    {siteLabel}
                </Text>
            </h2>
            {address && (
                <Link
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`}
                    target="_blank"
                >
                    <span className="whitespace-pre-line">{address}</span>
                </Link>
            )}
            <ContactLinks contact={location} />
        </Stack>
    );
}

function CompanySites({ company }: { company: Profile }) {
    const locations = company.locations ?? [];
    return (
        <Stack paddingBlock={3}>
            <Table aria-label="Company sites" wrap>
                <TableBody>
                    {locations.map((location) => {
                        const source = location.source_url ?? '';
                        return (
                            <TableRow key={`${location.kind}-${location.address}-${location.email}-${location.phone}`}>
                                <TableCell>
                                    <div className="wrap-anywhere">
                                        <Stack direction="horizontal" align="center" gap={2}>
                                            <Icon icon="map-pin" tile="soft" tone="muted" />
                                            <SiteAddress location={location} />
                                        </Stack>
                                    </div>
                                </TableCell>
                                <TableCell align="end">
                                    {source && (
                                        <Link href={source} isExternalLink>
                                            Source
                                        </Link>
                                    )}
                                </TableCell>
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>
        </Stack>
    );
}

function CompanyMetadata({ company }: { company: Profile }) {
    const metadata = (
        [
            {
                label: 'UID',
                value: company.uid,
                icon: 'building-2',
                href: `https://www.uid.admin.ch/Detail.aspx?uid_id=${company.uid}&lang=en`
            },
            { label: 'Sector', value: company.sector, icon: 'briefcase-business' },
            { label: 'Legal form', value: company.legal_form, icon: 'scale' },
            { label: 'Canton', value: company.canton, icon: 'map-pin' },
            { label: 'Address', value: company.address, icon: 'map-pin' }
        ] as const
    ).filter((item) => Boolean(item.value));
    return (
        <Stack as="aside" aria-label="Company information">
            <Stack as="dl">
                {metadata.map((item) => (
                    <Stack direction="horizontal" align="start" key={item.label}>
                        <Icon icon={item.icon} size="sm" tile="soft" tone="muted" />
                        <Box>
                            <dt>
                                <Text size="xs" tone="muted">
                                    {item.label}
                                </Text>
                            </dt>
                            <dd className="mt-0.5 text-sm wrap-anywhere whitespace-pre-line">
                                {'href' in item ? (
                                    <Link href={item.href} isExternalLink>
                                        {item.value}
                                    </Link>
                                ) : (
                                    item.value
                                )}
                            </dd>
                        </Box>
                    </Stack>
                ))}
            </Stack>
        </Stack>
    );
}

function CompanyDetails({ company, description }: { company: Profile; description: string }) {
    return (
        <Grid columns={{ md: 3 }} align="start" gap={8}>
            <Item columns={2}>
                <Tabs
                    key={company.id}
                    variant="line"
                    aria-label="Company details"
                    items={[
                        {
                            value: 'description',
                            label: 'Description',
                            content: (
                                <Stack paddingBlock={3}>
                                    {description && (
                                        <p className="leading-6 wrap-anywhere whitespace-pre-line">{description}</p>
                                    )}
                                </Stack>
                            )
                        },
                        { value: 'sites', label: 'Sites', content: <CompanySites company={company} /> }
                    ]}
                />
            </Item>
            <CompanyMetadata company={company} />
        </Grid>
    );
}

/** Presents company details without account or claiming workflows. */
export default function Company() {
    const { company } = useLoaderData<typeof loader>();
    const description = company.description ?? '';
    const website = company.website ?? '';
    return (
        <Page
            title={`${company.name} | LongLink`}
            description={description || `Company and contact details for ${company.name}.`}
        >
            <link rel="canonical" href={new URL(`/ch/${encodeURIComponent(company.slug)}`, siteUrl).href} />
            <Stack as="main" container="5xl" gap={6}>
                <Stack direction="horizontal" align="center" justify="between" gap={4}>
                    <Link href="/explore/companies/">
                        <ArrowLeft size={16} aria-hidden />
                        Companies
                    </Link>
                    {typeof company.registry_url === 'string' && company.registry_url !== '' && (
                        <Link href={company.registry_url} isExternalLink variant="outline">
                            Registry
                        </Link>
                    )}
                </Stack>
                <Stack as="header" direction="horizontal" align="start" gap={4}>
                    <Avatar src={company.logo} name={company.name} shape="rounded" size="lg" aria-hidden />
                    <Box>
                        <Heading level={1} size={2}>
                            {company.name}
                        </Heading>
                        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 wrap-anywhere empty:hidden [&_a]:max-w-full">
                            {website && (
                                <Link tone="muted" href={website} target="_blank">
                                    {new URL(website).hostname}
                                </Link>
                            )}
                            <ContactLinks contact={company} />
                        </div>
                    </Box>
                </Stack>
                <CompanyDetails company={company} description={description} />
            </Stack>
        </Page>
    );
}

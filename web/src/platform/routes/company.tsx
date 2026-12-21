import { siteUrl } from '@/site';
import { api, ApiError } from '@/lib/api';
import { Link } from '@/components/ui/link';
import { Page } from '@/components/ui/page';
import { ArrowLeft, ArrowUpRight } from 'lucide-react';
import { zCompanyProfile } from '@/lib/generated/platform-api-v1/zod.gen';
import { replace, useLoaderData, type LoaderFunctionArgs } from 'react-router';
import {
    Avatar,
    Box,
    Grid,
    Heading,
    Icon,
    Item,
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
    let payload: unknown;
    try {
        payload = await api
            .get(`/api/v1/companies/${encodeURIComponent(slug)}`, { signal: request.signal })
            .json<unknown>();
    } catch (error) {
        if (error instanceof ApiError && error.status === 409 && slug.length <= 255) {
            const uid = slug.toUpperCase().replace(/[-.]/gu, '');
            if (/^CHE[0-9]{9}$/u.test(uid)) throw replace(`/explore/companies/?q=${encodeURIComponent(uid)}`);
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
    const website = company.website ?? '';
    const email = company.email ?? '';
    const phone = company.phone ?? '';
    const description = company.description ?? '';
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
    const locations = company.locations ?? [];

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
                        <Link href={company.registry_url} target="_blank" rel="noopener noreferrer" variant="outline">
                            Registry
                            <ArrowUpRight size={14} aria-hidden />
                        </Link>
                    )}
                </Stack>
                <Stack as="header" direction="horizontal" align="start" gap={4}>
                    <Avatar src={company.logo} name={company.name} shape="rounded" size="lg" aria-hidden />
                    <Box>
                        <Heading level={1} size={2}>
                            {company.name}
                        </Heading>
                        {(website || email || phone) && (
                            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm break-all text-muted-foreground">
                                {website && (
                                    <a
                                        href={website}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="hover:text-foreground hover:underline underline-offset-4"
                                    >
                                        {new URL(website).hostname}
                                    </a>
                                )}
                                {email && (
                                    <a
                                        href={`mailto:${encodeURIComponent(email)}`}
                                        className="hover:text-foreground hover:underline underline-offset-4"
                                    >
                                        {email}
                                    </a>
                                )}
                                {phone && (
                                    <a
                                        href={`tel:${encodeURIComponent(phone)}`}
                                        className="hover:text-foreground hover:underline underline-offset-4"
                                    >
                                        {phone}
                                    </a>
                                )}
                            </div>
                        )}
                    </Box>
                </Stack>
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
                                                <p className="leading-6 whitespace-pre-line [overflow-wrap:anywhere]">
                                                    {description}
                                                </p>
                                            )}
                                        </Stack>
                                    )
                                },
                                {
                                    value: 'sites',
                                    label: 'Sites',
                                    content: (
                                        <Stack paddingBlock={3}>
                                            <Table aria-label="Company sites" wrap>
                                                <TableBody>
                                                    {locations.map((location) => {
                                                        const address = location.address ?? '';
                                                        const siteEmail = location.email ?? '';
                                                        const sitePhone = location.phone ?? '';
                                                        const source = location.source_url ?? '';
                                                        let siteLabel;
                                                        if (location.kind === 'operating') {
                                                            siteLabel = 'Operating site';
                                                        } else if (location.kind === 'administrative') {
                                                            siteLabel = 'Administrative office';
                                                        } else {
                                                            siteLabel = 'Location';
                                                        }

                                                        return (
                                                            <TableRow
                                                                key={`${location.kind}-${location.address}-${location.email}-${location.phone}`}
                                                            >
                                                                <TableCell>
                                                                    <div className="flex min-w-0 items-center gap-2 [overflow-wrap:anywhere]">
                                                                        <Icon icon="map-pin" tile="soft" tone="muted" />
                                                                        <Stack align="start" gap={1}>
                                                                            <h2>
                                                                                <Text size="xs" tone="muted">
                                                                                    {siteLabel}
                                                                                </Text>
                                                                            </h2>
                                                                            {address && (
                                                                                <a
                                                                                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`}
                                                                                    target="_blank"
                                                                                    rel="noopener noreferrer"
                                                                                    className="whitespace-pre-line hover:underline underline-offset-4"
                                                                                >
                                                                                    {address}
                                                                                </a>
                                                                            )}
                                                                            {siteEmail && (
                                                                                <a
                                                                                    href={`mailto:${encodeURIComponent(siteEmail)}`}
                                                                                    className="text-muted-foreground hover:text-foreground hover:underline underline-offset-4"
                                                                                >
                                                                                    {siteEmail}
                                                                                </a>
                                                                            )}
                                                                            {sitePhone && (
                                                                                <a
                                                                                    href={`tel:${encodeURIComponent(sitePhone)}`}
                                                                                    className="text-muted-foreground hover:text-foreground hover:underline underline-offset-4"
                                                                                >
                                                                                    {sitePhone}
                                                                                </a>
                                                                            )}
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
                                    )
                                }
                            ]}
                        />
                    </Item>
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
                                        <dd className="mt-0.5 text-sm whitespace-pre-line [overflow-wrap:anywhere]">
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
                </Grid>
            </Stack>
        </Page>
    );
}

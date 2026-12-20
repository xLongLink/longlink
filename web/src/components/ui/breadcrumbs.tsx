import { Box } from '@xlonglink/core/ui/box';
import { startCase } from 'es-toolkit/compat';
import { Fragment, type ReactNode } from 'react';
import { Link as RouterLink, useLocation } from 'react-router';
import {
    Breadcrumb,
    BreadcrumbItem as BreadcrumbEntry,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator
} from '@xlonglink/core/ui/breadcrumb';

export type BreadcrumbItem = { label: ReactNode; href?: string };

/** Decodes a URL path segment without throwing for malformed percent encoding. */
function decodePathSegment(segment: string): string {
    try {
        return decodeURIComponent(segment);
    } catch {
        return segment;
    }
}

/** Builds breadcrumb labels and cumulative links without choosing current-item presentation. */
export function buildBreadcrumbs(pathname: string, labels?: Record<string, string>): { label: string; href: string }[] {
    // Apply the shared trailing-slash convention to each cumulative path.
    const segments = pathname.split('/').filter(Boolean);

    return segments.map((segment, index) => {
        const decoded = decodePathSegment(segment);
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(decoded);

        return {
            label: labels?.[segment] ?? (isUuid ? decoded : startCase(decoded)),
            href: `/${segments.slice(0, index + 1).join('/')}/`
        };
    });
}

/** Renders breadcrumb items derived from the current URL path. */
export function PathBreadcrumb({ labels, root }: { labels?: Record<string, string>; root?: BreadcrumbItem }) {
    const { pathname } = useLocation();
    const items = buildBreadcrumbs(pathname, labels);

    return <Breadcrumbs items={root ? [root, ...items] : items} />;
}

/** Renders native ancestor links and marks only the final item as the current page. */
export function Breadcrumbs({ items }: { items: readonly BreadcrumbItem[] }) {
    return (
        <Box overflow="hidden">
            <Breadcrumb aria-label="Breadcrumb">
                <BreadcrumbList>
                    {items.map(({ label, href }, index) => {
                        let entry;
                        if (index === items.length - 1) {
                            entry = (
                                <BreadcrumbPage>
                                    <span className="block max-w-full truncate">{label}</span>
                                </BreadcrumbPage>
                            );
                        } else if (href === undefined) {
                            entry = <span className="min-w-0 truncate">{label}</span>;
                        } else {
                            entry = (
                                <BreadcrumbLink render={<RouterLink to={href} />}>
                                    <span className="block max-w-full truncate">{label}</span>
                                </BreadcrumbLink>
                            );
                        }

                        return (
                            <Fragment key={href ?? index}>
                                {index > 0 && <BreadcrumbSeparator />}
                                <BreadcrumbEntry>{entry}</BreadcrumbEntry>
                            </Fragment>
                        );
                    })}
                </BreadcrumbList>
            </Breadcrumb>
        </Box>
    );
}

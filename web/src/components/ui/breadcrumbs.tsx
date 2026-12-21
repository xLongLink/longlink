import { useLocation } from 'react-router';
import { startCase } from 'es-toolkit/compat';
import { Breadcrumbs, type BreadcrumbEntry } from '@xlonglink/core/ui';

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
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(decoded);

        return {
            label: labels?.[segment] ?? (isUuid ? decoded : startCase(decoded)),
            href: `/${segments.slice(0, index + 1).join('/')}/`
        };
    });
}

/** Renders breadcrumb items derived from the current URL path. */
export function PathBreadcrumb({ labels, root }: { labels?: Record<string, string>; root?: BreadcrumbEntry }) {
    const { pathname } = useLocation();
    const items = buildBreadcrumbs(pathname, labels);

    return <Breadcrumbs items={root ? [root, ...items] : items} />;
}

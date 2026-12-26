import { Link, Navigate, Outlet, useLocation } from 'react-router';

import { ActionSketch } from '@/components/svg/action';
import { ApiSketch } from '@/components/svg/api';
import { BucketSketch } from '@/components/svg/bucket';
import { BuildingSketch } from '@/components/svg/building';
import { ChartsSketch } from '@/components/svg/charts';
import { ComputeSketch } from '@/components/svg/compute';
import { ComputeSpaceSketch } from '@/components/svg/compute-space';
import { DatabaseSketch } from '@/components/svg/database';
import { DisplaySketch } from '@/components/svg/display';
import { DocsSketch } from '@/components/svg/docs';
import { EnvironmentsSketch } from '@/components/svg/environments';
import { FormSketch } from '@/components/svg/form';
import { HooksSketch } from '@/components/svg/hooks';
import { LayoutsSketch } from '@/components/svg/layouts';
import { MapsSketch } from '@/components/svg/maps';
import { McpSketch } from '@/components/svg/mcp';
import { MembersSketch } from '@/components/svg/members';
import { PlatformSketch } from '@/components/svg/platform';
import { PostgresSketch } from '@/components/svg/postgres';
import { PrefixSketch } from '@/components/svg/prefix';
import { RoutesSketch } from '@/components/svg/routes';
import { ScaleToZeroSketch } from '@/components/svg/scale-to-zero';
import { SchemaSketch } from '@/components/svg/schema';
import { SdkSketch } from '@/components/svg/sdk';
import { ServiceSketch } from '@/components/svg/service';
import { SolutionsSketch } from '@/components/svg/solutions';
import { StorageSketch } from '@/components/svg/storage';
import { TestingSketch } from '@/components/svg/testing';
import { ViewsSketch } from '@/components/svg/views';
import { Page } from '@/components/ui/page';
import { guides } from '@/lib/documentation';
import {
    componentDocumentation,
    documentationNavigation,
    documentationNavPath,
    documentationPages,
    viewCategories,
    viewsUrl
} from '@/platform/publications';

import { Reader } from './reader';

const sketches = {
    '/docs': DocsSketch,
    '/docs/sdk': SdkSketch,
    '/docs/sdk/environments': EnvironmentsSketch,
    '/docs/sdk/routes': RoutesSketch,
    '/docs/sdk/storage': StorageSketch,
    '/docs/sdk/database': DatabaseSketch,
    [viewsUrl]: ViewsSketch,
    '/docs/sdk/testing': TestingSketch,
    '/docs/sdk/building': BuildingSketch,
    Hooks: HooksSketch,
    Layouts: LayoutsSketch,
    Action: ActionSketch,
    Display: DisplaySketch,
    Form: FormSketch,
    Charts: ChartsSketch,
    Maps: MapsSketch,
    '/docs/api': ApiSketch,
    '/docs/api/mcp': McpSketch,
    '/docs/api/self-hosted/platform': PlatformSketch,
    '/docs/api/self-hosted/compute': ComputeSketch,
    '/docs/api/organizations': () => (
        <div className="flex items-center">
            <MembersSketch />
            <SolutionsSketch />
            <PostgresSketch />
            <BucketSketch />
            <ComputeSpaceSketch />
        </div>
    ),
    '/docs/api/solutions': () => (
        <div className="flex items-center">
            <ServiceSketch />
            <ScaleToZeroSketch />
            <SchemaSketch />
            <PrefixSketch />
        </div>
    )
};

export default function DocumentationLayout() {
    const { pathname, hash, search } = useLocation();
    const path = pathname.replace(/\/+$/u, '');
    if (path === viewsUrl && hash) {
        const target = viewCategories.find(({ category }) => `#${category.toLowerCase()}` === hash);
        if (target) return <Navigate replace to={`${target.url}/${search}`} />;
    }
    const legacyHooks = path === `${viewsUrl}/react-hooks`;
    const component = componentDocumentation.find(({ slug }) => path === `${viewsUrl}/${slug}`);
    const destination = legacyHooks ? `${viewsUrl}/hooks` : (component?.path ?? path);
    const page = documentationPages.find(({ url }) => url === destination);
    if (!page)
        return (
            <Reader>
                <Outlet />
            </Reader>
        );

    if (!component && page.section === 'Views' && (hash || legacyHooks)) {
        const anchor = hash.slice(1).toLowerCase();
        const target = page.components.find(({ slug, name }) => slug === anchor || name.toLowerCase() === anchor);
        if (target) return <Navigate replace to={`${viewsUrl}/${target.slug}/${search}`} />;
        if (legacyHooks || anchor === 'react-hooks') return <Navigate replace to={`${page.url}/${search}`} />;
    }
    const guide = guides[page.url];
    const heading = component?.name ?? page.title;
    const source = component ? `sdk/views/${component.slug}.mdx` : (guide?.source ?? 'sdk/views.tsx');
    const Sketch = sketches[page.section === 'Views' ? page.category : page.url];
    return (
        <Page
            title={guide ? `${page.title} | LongLink ${page.section} Documentation` : `${heading} | LongLink Views`}
            description={guide?.frontmatter.description ?? `${heading} examples and properties for LongLink Views.`}
        >
            <Reader
                navigation={documentationNavigation}
                currentPath={documentationNavPath(path)}
                updated={guide?.frontmatter.updated}
                edit={`https://github.com/xLongLink/longlink/edit/main/web/src/platform/routes/docs/${source}`}
            >
                {component && <Link to={page.url}>{page.title}</Link>}
                <h1>{heading}</h1>
                {!component && (
                    <div className="mb-6">
                        <Sketch />
                    </div>
                )}
                {path === viewsUrl && (
                    <nav aria-label="View categories" className="not-prose mb-8 flex flex-wrap gap-3">
                        {viewCategories.map(({ url, title, category }) => {
                            const CategorySketch = sketches[category];
                            return (
                                <Link
                                    key={url}
                                    to={url}
                                    className="border-border bg-card text-card-foreground hover:border-primary focus-visible:outline-primary flex min-w-24 flex-1 basis-[22%] flex-col items-center gap-2 rounded-xl border py-4 text-sm font-medium no-underline transition-colors focus-visible:outline-2"
                                >
                                    <div className="w-full max-w-28">
                                        <CategorySketch compact />
                                    </div>
                                    {title}
                                </Link>
                            );
                        })}
                    </nav>
                )}
                <Outlet context={page.section === 'Views' ? (component ?? page.components) : guide} />
            </Reader>
        </Page>
    );
}

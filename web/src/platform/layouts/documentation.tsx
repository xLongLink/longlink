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
    viewPaths,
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
    [viewPaths.Hooks]: HooksSketch,
    [viewPaths.Layouts]: LayoutsSketch,
    [viewPaths.Action]: ActionSketch,
    [viewPaths.Display]: DisplaySketch,
    [viewPaths.Form]: FormSketch,
    [viewPaths.Charts]: ChartsSketch,
    [viewPaths.Maps]: MapsSketch,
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

// # Pages
const pages = documentationPages.map(({ url, title, section, components }) => {
    const guide = guides[url];
    return {
        url,
        Sketch: sketches[url],
        title: guide ? `${title} | LongLink ${section} Documentation` : `${title} | LongLink Views`,
        description: guide?.frontmatter.description ?? `${title} examples and properties for LongLink Views.`,
        source: guide?.source ?? 'sdk/views.tsx',
        heading: title,
        guide,
        components
    };
});

export default function DocumentationLayout() {
    const { pathname, hash, search } = useLocation();
    const path = pathname.replace(/\/+$/u, '');
    if (path === viewsUrl && hash) {
        const category = Object.entries(viewPaths).find(([name]) => `#${name.toLowerCase()}` === hash);
        if (category) return <Navigate replace to={`${category[1]}/${search}`} />;
    }
    const legacyHooks = path === `${viewsUrl}/react-hooks`;
    const component = componentDocumentation.find(({ slug }) => path === `${viewsUrl}/${slug}`);
    const page = pages.find(({ url }) => url === (legacyHooks ? viewPaths.Hooks : (component?.path ?? path)));
    if (!component && page?.components.length) {
        const anchor = hash.slice(1).toLowerCase();
        const target = page.components.find(({ slug, name }) => slug === anchor || name.toLowerCase() === anchor);
        if (target) return <Navigate replace to={`${viewsUrl}/${target.slug}/${search}`} />;
        if (legacyHooks || anchor === 'react-hooks') return <Navigate replace to={`${viewPaths.Hooks}/${search}`} />;
    }
    const source = component ? `sdk/views/${component.slug}.mdx` : page?.source;
    return page ? (
        <Page
            title={component ? `${component.name} | LongLink Views` : page.title}
            description={component ? `${component.name} example and properties for LongLink Views.` : page.description}
        >
            <Reader
                navigation={documentationNavigation}
                currentPath={documentationNavPath(path)}
                updated={page.guide?.frontmatter.updated}
                edit={`https://github.com/xLongLink/longlink/edit/main/web/src/platform/routes/docs/${source}`}
            >
                {component && <Link to={page.url}>{page.heading}</Link>}
                <h1>{component?.name ?? page.heading}</h1>
                {!component && (
                    <div className="mb-6">
                        <page.Sketch />
                    </div>
                )}
                {path === viewsUrl && (
                    <nav aria-label="View categories" className="not-prose mb-8 flex flex-wrap gap-3">
                        {viewCategories.map(({ url, title }) => {
                            const Sketch = sketches[url];
                            return (
                                <Link
                                    key={url}
                                    to={url}
                                    className="border-border bg-card text-card-foreground hover:border-primary focus-visible:outline-primary flex min-w-24 flex-1 basis-[22%] flex-col items-center gap-2 rounded-xl border py-4 text-sm font-medium no-underline transition-colors focus-visible:outline-2"
                                >
                                    <div className="w-full max-w-28">
                                        <Sketch compact />
                                    </div>
                                    {title}
                                </Link>
                            );
                        })}
                    </nav>
                )}
                <Outlet context={component ?? page.guide ?? page.components} />
            </Reader>
        </Page>
    ) : (
        <Reader>
            <Outlet />
        </Reader>
    );
}

import { Outlet, useLocation } from 'react-router';

import { ApiSketch } from '@/components/svg/api';
import { BucketSketch } from '@/components/svg/bucket';
import { BuildingSketch } from '@/components/svg/building';
import { ComputeSketch } from '@/components/svg/compute';
import { ComputeSpaceSketch } from '@/components/svg/compute-space';
import { DatabaseSketch } from '@/components/svg/database';
import { DocsSketch } from '@/components/svg/docs';
import { EnvironmentsSketch } from '@/components/svg/environments';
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
import { Reader } from '@/platform/layouts/reader';
import { documentationNavigation, viewsUrl } from '@/platform/publications';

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
    const path = useLocation().pathname.replace(/\/+$/u, '');
    const page = documentationNavigation.find(({ url }) => url === path);
    if (!page)
        return (
            <Reader>
                <Outlet />
            </Reader>
        );

    const guide = guides[page.url];
    const Sketch = sketches[page.url];
    return (
        <Page
            title={`${page.title} | LongLink ${page.section} Documentation`}
            description={guide?.frontmatter.description ?? page.title}
        >
            <Reader
                navigation={documentationNavigation}
                currentPath={path}
                updated={guide?.frontmatter.updated}
                edit={`https://github.com/xLongLink/longlink/edit/main/web/src/platform/routes/docs/${guide?.source}`}
            >
                <h1>{page.title}</h1>
                <div className="mb-6">
                    <Sketch />
                </div>
                <Outlet context={guide} />
            </Reader>
        </Page>
    );
}

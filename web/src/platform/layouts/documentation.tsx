import { Link, Stack } from '@xlonglink/core/ui';
import { Navigate, Outlet, useLocation } from 'react-router';

import { Page } from '@/components/ui/page';
import { guides } from '@/lib/documentation';
import {
    documentationNavigation,
    documentationNavPath,
    documentationPages,
    viewCategories,
    viewPaths,
    viewsUrl
} from '@/platform/publications';

import { Reader } from './reader';

// # Pages
const pages = documentationPages.map(({ url, title, section, components }) => {
    const guide = guides[url];
    return {
        url,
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
    const page = pages.find(({ url }) => url === path);
    return page ? (
        <Page title={page.title} description={page.description}>
            <Reader
                navigation={documentationNavigation}
                currentPath={documentationNavPath(path)}
                updated={page.guide?.frontmatter.updated}
                edit={`https://github.com/xLongLink/longlink/edit/main/web/src/platform/routes/docs/${page.source}`}
            >
                <h1>{page.heading}</h1>
                {path === viewsUrl && (
                    <Stack
                        as="nav"
                        aria-label="View categories"
                        direction="horizontal"
                        wrap="wrap"
                        justify="center"
                        gap={4}
                        paddingBlock={4}
                    >
                        {viewCategories.map(({ url, title }) => (
                            <Link key={url} href={url}>
                                {title}
                            </Link>
                        ))}
                    </Stack>
                )}
                <Outlet context={page.guide ?? page.components} />
            </Reader>
        </Page>
    ) : (
        <Reader>
            <Outlet />
        </Reader>
    );
}

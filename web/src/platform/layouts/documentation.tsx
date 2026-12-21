import { Reader } from './reader';
import { Page } from '@/components/ui/page';
import { guides } from '@/lib/documentation';
import type { ComponentPropsWithoutRef } from 'react';
import { Link, Outlet, useLocation, Navigate } from 'react-router';
import { CodeBlock, DocsTable, DocsTabs } from '@xlonglink/core/docs';
import {
    documentationPages,
    documentationNavigation,
    documentationNavPath,
    viewCategories,
    viewPaths,
    viewsUrl
} from '@/platform/publications';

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

// # Navigation
function DocsLink({ href, children, ...props }: ComponentPropsWithoutRef<'a'>) {
    if (href?.startsWith('/docs') !== true)
        return (
            <a href={href} {...props}>
                {children}
            </a>
        );
    return (
        <Link to={href} {...props}>
            {children}
        </Link>
    );
}

const anchorTag = 'a';
const elements = { [anchorTag]: DocsLink, pre: CodeBlock, table: DocsTable, DocsTabs };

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
                    <nav
                        aria-label="View categories"
                        className="mb-8 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm"
                    >
                        {viewCategories.map(({ url, title }) => (
                            <Link key={url} to={url}>
                                {title}
                            </Link>
                        ))}
                    </nav>
                )}
                <Outlet context={page.guide ? { guide: page.guide, elements } : page.components} />
            </Reader>
        </Page>
    ) : (
        <Reader>
            <Outlet />
        </Reader>
    );
}

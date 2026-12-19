import { Page } from '@/components/ui/page';
import { guides } from '@/lib/documentation';
import { Navbar } from '@/components/ui/navbar';
import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { Link, Outlet, useLocation, Navigate } from 'react-router';
import { documentationPages, viewPaths } from '@/platform/publications';
import { CodeBlock, DocsLayout, DocsTable } from '@xlonglink/core/docs';
import '@xlonglink/core/docs/styles.css';

// # Pages
const pages = documentationPages.map(({ url, title, section, components }) => {
    const guide = guides[url];
    const { description, updated } = guide?.frontmatter ?? {
        description: `${title} examples and properties for LongLink Views.`,
        updated: '2026-10-02'
    };
    return {
        url,
        section,
        title: guide ? `${title} | LongLink ${section} Documentation` : `${title} | LongLink Views`,
        description,
        source: guide?.source ?? 'sdk/views.tsx',
        heading: title,
        updated,
        guide,
        components
    };
});

// # Navigation
function DocsLink({ href, ...props }: ComponentPropsWithoutRef<'a'>) {
    if (!href?.startsWith('/docs')) return <a href={href} {...props} />;
    return <Link to={href} {...props} />;
}

function renderHeader(controls: ReactNode) {
    return <Navbar maxWidth="100%" bordered={false} controls={controls} />;
}

const elements = { a: DocsLink, pre: CodeBlock, table: DocsTable };

export default function DocumentationLayout() {
    const { pathname, hash, search } = useLocation();
    const path = pathname.replace(/\/+$/, '');
    if (path === '/docs/sdk/views' && hash) {
        const category = Object.entries(viewPaths).find(([name]) => `#${name.toLowerCase()}` === hash);
        if (category) return <Navigate replace to={`${category[1]}/${search}`} />;
    }
    const page = pages.find(({ url }) => url === path);
    return page ? (
        <Page title={page.title} description={page.description}>
            <DocsLayout
                navigation={documentationPages}
                link={Link}
                renderHeader={renderHeader}
                currentPath={path}
                updated={page.updated}
                edit={`https://github.com/xLongLink/longlink/edit/main/web/src/platform/routes/docs/${page.source}`}
            >
                <h1>{page.heading}</h1>
                <Outlet context={page.guide ? { guide: page.guide, elements } : page.components} />
            </DocsLayout>
        </Page>
    ) : (
        <DocsLayout renderHeader={renderHeader}>
            <Outlet />
        </DocsLayout>
    );
}

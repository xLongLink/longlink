import { Page } from '@/components/ui/page';
import { guides } from '@/lib/documentation';
import { Navbar } from '@/components/ui/navbar';
import { DocsLayout, Documentation } from '@xlonglink/core/docs';
import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { Link, Outlet, useLocation, Navigate } from 'react-router';
import { documentationPages, viewPaths } from '@/platform/publications';
import '@xlonglink/core/docs/styles.css';

// # Pages
const pages = documentationPages.map(({ url, title, section, icon, components }) => {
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
        frontmatter: { title, icon, updated },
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

const layout = { pages, link: DocsLink, renderHeader, search: false };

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
            <Documentation
                {...layout}
                pathname={path}
                editPage={(source) =>
                    `https://github.com/xLongLink/longlink/edit/main/web/src/platform/routes/docs/${source}`
                }
            >
                {(elements) => <Outlet context={page.guide ? { guide: page.guide, elements } : page.components} />}
            </Documentation>
        </Page>
    ) : (
        <DocsLayout {...layout}>
            <Outlet />
        </DocsLayout>
    );
}

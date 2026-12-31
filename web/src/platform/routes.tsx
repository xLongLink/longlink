import { Router } from '@xlonglink/core/router';
import type { ComponentType } from 'react';
import { Navigate, type RouteObject, ScrollRestoration, useLocation } from 'react-router';

import { adminPages } from './admin';
import { componentDocumentation, documentationPages, legalPages } from './publications';
import PlatformRoot, { AccountLayout, HydrateFallback } from './root';

function page(load: () => Promise<{ default: ComponentType }>) {
    return async () => {
        const { default: Component, ...route } = await load();
        return { Component, ...route };
    };
}

function EditorRedirect() {
    const { pathname, search, hash } = useLocation();
    return <Navigate replace to={{ pathname: `/editor${pathname}`, search, hash }} />;
}

const organizationPages = [
    { path: 'orgs/:organization', lazy: page(async () => await import('./routes/orgs/organization')) },
    { path: 'orgs/:organization/settings', lazy: page(async () => await import('./routes/orgs/settings')) },
    { path: 'orgs/:organization/solutions/:solution/*', lazy: page(async () => await import('./routes/orgs/solution')) }
];
const accountPages = [
    { path: 'user/organizations', lazy: page(async () => await import('./routes/user/organizations')) },
    { path: 'user/settings', lazy: page(async () => await import('./routes/user/settings')) }
];

export default [
    {
        element: (
            <Router>
                <PlatformRoot />
                <ScrollRestoration />
            </Router>
        ),
        HydrateFallback,
        children: [
            {
                lazy: page(async () => await import('./layouts/page')),
                children: [
                    { index: true, handle: 'sitemap', lazy: page(async () => await import('./routes/index')) },
                    {
                        path: 'solutions',
                        handle: 'sitemap',
                        lazy: page(async () => await import('./routes/solutions'))
                    },
                    { path: 'pricing', handle: 'sitemap', lazy: page(async () => await import('./routes/pricing')) },
                    {
                        path: 'explore',
                        handle: 'sitemap',
                        lazy: page(async () => await import('./routes/explore-solutions')),
                        id: 'explore'
                    }
                ]
            },
            {
                path: 'ch/*',
                handle: 'not-found',
                lazy: page(async () => await import('../components/layouts/not-found'))
            },
            {
                path: 'explore/companies/*',
                handle: 'not-found',
                lazy: page(async () => await import('../components/layouts/not-found'))
            },
            {
                path: 'explore/solutions/*',
                handle: 'not-found',
                lazy: page(async () => await import('../components/layouts/not-found')),
                id: 'retired-solutions'
            },
            {
                path: 'branding/*',
                handle: 'not-found',
                lazy: page(async () => await import('../components/layouts/not-found')),
                id: 'retired-branding'
            },
            {
                id: 'public-solution',
                path: ':organization/:solution/*',
                lazy: page(async () => await import('./routes/public-solution'))
            },
            {
                id: 'documentation',
                lazy: page(async () => await import('./layouts/documentation')),
                children: [
                    ...documentationPages.map((entry) => ({
                        path: entry.url.slice(1),
                        handle: 'sitemap',
                        id: entry.url.slice(1),
                        lazy:
                            'components' in entry
                                ? page(async () => await import('./routes/docs/sdk/views'))
                                : page(async () => await import('./routes/docs/index'))
                    })),
                    ...[...componentDocumentation, { slug: 'react-hooks' }].map(({ slug }) => ({
                        path: `docs/sdk/views/${slug}`,
                        id: `view-${slug}`,
                        handle: slug === 'react-hooks' ? undefined : 'sitemap',
                        lazy: page(async () => await import('./routes/docs/sdk/views'))
                    })),
                    {
                        path: 'docs/*',
                        handle: 'not-found',
                        lazy: page(async () => await import('../components/layouts/not-found')),
                        id: 'docs-not-found'
                    }
                ]
            },
            {
                lazy: page(async () => await import('./layouts/legal')),
                children: legalPages.map(({ url, load }) => ({
                    path: url.slice(1),
                    handle: 'sitemap',
                    lazy: page(load)
                }))
            },
            {
                Component: AccountLayout,
                children: [
                    { path: 'login', handle: 'prerender', lazy: page(async () => await import('./routes/auth/login')) },
                    { path: 'mcp/authorize', lazy: page(async () => await import('./routes/auth/mcp')) },
                    { path: 'auth/register', lazy: page(async () => await import('./routes/auth/register')) },
                    { path: 'auth/verify-email', lazy: page(async () => await import('./routes/auth/verify-email')) },
                    {
                        path: 'auth/forgot-password',
                        lazy: page(async () => await import('./routes/auth/forgot-password'))
                    },
                    {
                        path: 'auth/reset-password',
                        lazy: page(async () => await import('./routes/auth/reset-password'))
                    }
                ]
            },
            {
                path: '404',
                handle: 'prerender',
                lazy: page(async () => await import('./routes/not-found')),
                id: 'not-found'
            },
            {
                id: 'catch-all',
                path: '*',
                handle: 'not-found',
                lazy: page(async () => await import('./routes/not-found'))
            },
            ...[...accountPages, ...organizationPages].map(({ path }) => ({ path, Component: EditorRedirect })),
            {
                lazy: page(async () => await import('./layouts/editor')),
                children: [
                    { path: 'editor', handle: 'static', element: null },
                    {
                        lazy: page(async () => await import('./layouts/authenticated')),
                        children: [
                            ...accountPages.map((route) => ({ ...route, path: `editor/${route.path}` })),
                            {
                                lazy: page(async () => await import('./layouts/organization-access')),
                                children: organizationPages.map((route) => ({ ...route, path: `editor/${route.path}` }))
                            }
                        ]
                    }
                ]
            },
            {
                lazy: page(async () => await import('./layouts/authenticated')),
                children: [
                    {
                        lazy: page(async () => await import('./layouts/admin-access')),
                        children: adminPages.map(({ path, load }) => ({
                            id: `admin-${path}`,
                            path: `admin/${path}`,
                            lazy: page(load)
                        }))
                    }
                ]
            }
        ]
    }
] satisfies RouteObject[];

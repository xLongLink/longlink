import { Router } from '@xlonglink/core/router';
import type { ComponentType } from 'react';
import { type RouteObject, ScrollRestoration } from 'react-router';

import { componentDocumentation, documentationPages, legalPages } from './publications';
import PlatformRoot, { HydrateFallback } from './root';
import { loader } from './routes/companies';

function page(load: () => Promise<{ default: ComponentType }>) {
    return async () => {
        const { default: Component, ...route } = await load();
        return { Component, ...route };
    };
}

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
                    { path: 'ch', loader, id: 'companies' },
                    { path: 'ch/:slug', lazy: page(async () => await import('./routes/company')), id: 'company' }
                ]
            },
            {
                lazy: page(async () => await import('./layouts/explore')),
                children: [
                    {
                        path: 'explore',
                        handle: 'sitemap',
                        lazy: page(async () => await import('./routes/explore-solutions')),
                        id: 'explore'
                    },
                    {
                        path: 'explore/companies',
                        lazy: page(async () => await import('./routes/explore-companies')),
                        id: 'explore-companies'
                    }
                ]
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
                    ...documentationPages.map(({ url, components }) => ({
                        path: url.slice(1),
                        handle: 'sitemap',
                        id: url.slice(1),
                        lazy:
                            components.length > 0
                                ? page(async () => await import('./routes/docs/sdk/views'))
                                : page(async () => await import('./routes/docs/index'))
                    })),
                    ...componentDocumentation.map(({ slug }) => ({
                        path: `docs/sdk/views/${slug}`,
                        id: `view-${slug}`,
                        lazy: page(async () => await import('./routes/docs/redirect'))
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
                lazy: page(async () => await import('./layouts/account')),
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
                lazy: page(async () => await import('./layouts/brand')),
                children: [
                    {
                        path: '404',
                        handle: 'prerender',
                        lazy: page(async () => await import('../components/layouts/not-found')),
                        id: 'not-found'
                    },
                    {
                        id: 'catch-all',
                        path: '*',
                        handle: 'not-found',
                        lazy: page(async () => await import('../components/layouts/not-found'))
                    }
                ]
            },
            {
                lazy: page(async () => await import('./layouts/authenticated')),
                children: [
                    {
                        lazy: page(async () => await import('./layouts/user')),
                        children: [
                            {
                                path: 'user/organizations',
                                lazy: page(async () => await import('./routes/user/organizations'))
                            },
                            { path: 'user/settings', lazy: page(async () => await import('./routes/user/settings')) }
                        ]
                    },
                    {
                        lazy: page(async () => await import('./layouts/admin')),
                        children: [
                            {
                                id: 'admin-users',
                                path: 'admin/users',
                                lazy: page(async () => await import('./routes/admin/users'))
                            },
                            {
                                id: 'admin-solutions',
                                path: 'admin/solutions',
                                lazy: page(async () => await import('./routes/admin/solutions'))
                            },
                            {
                                id: 'admin-organizations',
                                path: 'admin/organizations',
                                lazy: page(async () => await import('./routes/admin/organizations'))
                            },
                            {
                                id: 'admin-compute',
                                path: 'admin/compute',
                                lazy: page(async () => await import('./routes/admin/compute'))
                            },
                            {
                                id: 'admin-operations',
                                path: 'admin/operations',
                                lazy: page(async () => await import('./routes/admin/operations'))
                            }
                        ]
                    },
                    {
                        lazy: page(async () => await import('./layouts/organization-access')),
                        children: [
                            {
                                lazy: page(async () => await import('./layouts/organization')),
                                children: [
                                    {
                                        path: 'orgs/:organization',
                                        index: true,
                                        lazy: page(async () => await import('./routes/orgs/organization'))
                                    },
                                    {
                                        path: 'orgs/:organization/settings',
                                        lazy: page(async () => await import('./routes/orgs/settings'))
                                    }
                                ]
                            },
                            {
                                path: 'orgs/:organization/solutions/:solution/*',
                                lazy: page(async () => await import('./routes/orgs/solution'))
                            }
                        ]
                    }
                ]
            }
        ]
    }
] satisfies RouteObject[];

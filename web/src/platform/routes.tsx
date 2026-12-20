import type { ComponentType } from 'react';
import { loader } from './routes/companies';
import PlatformRoot, { HydrateFallback } from './root';
import { ScrollRestoration, type RouteObject } from 'react-router';
import { documentationPages, legalPages, componentDocumentation } from './publications';

function page(load: () => Promise<{ default: ComponentType }>) {
    return async () => {
        const { default: Component, ...route } = await load();
        return { Component, ...route };
    };
}

export default [
    {
        element: (
            <>
                <PlatformRoot />
                <ScrollRestoration />
            </>
        ),
        HydrateFallback,
        children: [
            {
                lazy: page(() => import('./layouts/page')),
                children: [
                    { index: true, lazy: page(() => import('./routes/index')) },
                    { path: 'pricing', lazy: page(() => import('./routes/pricing')) },
                    { path: 'ch', loader, id: 'companies' },
                    { path: 'ch/:slug', lazy: page(() => import('./routes/company')), id: 'company' }
                ]
            },
            {
                lazy: page(() => import('./layouts/explore')),
                children: [
                    { path: 'solutions', lazy: page(() => import('./routes/explore-solutions')), id: 'solutions' },
                    {
                        path: 'explore/companies',
                        lazy: page(() => import('./routes/explore-companies')),
                        id: 'explore-companies'
                    }
                ]
            },
            {
                path: 'explore/solutions/*',
                handle: 'not-found',
                lazy: page(() => import('../components/layouts/not-found')),
                id: 'retired-solutions'
            },
            {
                path: 'branding/*',
                handle: 'not-found',
                lazy: page(() => import('../components/layouts/not-found')),
                id: 'retired-branding'
            },
            {
                id: 'public-solution',
                path: ':organization/:solution/*',
                lazy: page(() => import('./routes/public-solution'))
            },
            {
                id: 'documentation',
                lazy: page(() => import('./layouts/documentation')),
                children: [
                    ...documentationPages.map(({ url, components }) => ({
                        path: url.slice(1),
                        id: url.slice(1),
                        lazy:
                            components.length > 0
                                ? page(() => import('./routes/docs/sdk/views'))
                                : page(() => import('./routes/docs/index'))
                    })),
                    ...componentDocumentation.map(({ slug }) => ({
                        path: `docs/sdk/views/${slug}`,
                        id: `view-${slug}`,
                        lazy: page(() => import('./routes/docs/redirect'))
                    })),
                    {
                        path: 'docs/*',
                        handle: 'not-found',
                        lazy: page(() => import('../components/layouts/not-found')),
                        id: 'docs-not-found'
                    }
                ]
            },
            {
                lazy: page(() => import('./layouts/legal')),
                children: legalPages.map(({ url, load }) => ({ path: url.slice(1), lazy: page(load) }))
            },
            {
                lazy: page(() => import('./layouts/account')),
                children: [
                    { path: 'login', lazy: page(() => import('./routes/auth/login')) },
                    { path: 'mcp/authorize', lazy: page(() => import('./routes/auth/mcp')) },
                    { path: 'auth/register', lazy: page(() => import('./routes/auth/register')) },
                    { path: 'auth/verify-email', lazy: page(() => import('./routes/auth/verify-email')) },
                    { path: 'auth/forgot-password', lazy: page(() => import('./routes/auth/forgot-password')) },
                    { path: 'auth/reset-password', lazy: page(() => import('./routes/auth/reset-password')) }
                ]
            },
            {
                lazy: page(() => import('./layouts/brand')),
                children: [
                    {
                        path: '404',
                        handle: 'not-found',
                        lazy: page(() => import('../components/layouts/not-found')),
                        id: 'not-found'
                    },
                    {
                        id: 'catch-all',
                        path: '*',
                        handle: 'not-found',
                        lazy: page(() => import('../components/layouts/not-found'))
                    }
                ]
            },
            {
                lazy: page(() => import('./layouts/authenticated')),
                children: [
                    {
                        lazy: page(() => import('./layouts/user')),
                        children: [
                            { path: 'user/organizations', lazy: page(() => import('./routes/user/organizations')) },
                            { path: 'user/settings', lazy: page(() => import('./routes/user/settings')) }
                        ]
                    },
                    {
                        lazy: page(() => import('./layouts/admin')),
                        children: [
                            {
                                id: 'admin-users',
                                path: 'admin/users',
                                lazy: page(() => import('./routes/admin/users'))
                            },
                            {
                                id: 'admin-solutions',
                                path: 'admin/solutions',
                                lazy: page(() => import('./routes/admin/solutions'))
                            },
                            {
                                id: 'admin-organizations',
                                path: 'admin/organizations',
                                lazy: page(() => import('./routes/admin/organizations'))
                            },
                            {
                                id: 'admin-compute',
                                path: 'admin/compute',
                                lazy: page(() => import('./routes/admin/compute'))
                            },
                            {
                                id: 'admin-operations',
                                path: 'admin/operations',
                                lazy: page(() => import('./routes/admin/operations'))
                            }
                        ]
                    },
                    {
                        lazy: page(() => import('./layouts/organization-access')),
                        children: [
                            {
                                lazy: page(() => import('./layouts/organization')),
                                children: [
                                    {
                                        path: 'orgs/:organization',
                                        index: true,
                                        lazy: page(() => import('./routes/orgs/organization'))
                                    },
                                    {
                                        path: 'orgs/:organization/settings',
                                        lazy: page(() => import('./routes/orgs/settings'))
                                    }
                                ]
                            },
                            {
                                path: 'orgs/:organization/solutions/:solution/*',
                                lazy: page(() => import('./routes/orgs/solution'))
                            }
                        ]
                    }
                ]
            }
        ]
    }
] satisfies RouteObject[];

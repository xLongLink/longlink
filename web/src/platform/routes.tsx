import { Router } from '@xlonglink/core/router';
import type { ComponentType } from 'react';
import { Navigate, type RouteObject, ScrollRestoration, useLocation } from 'react-router';

import { adminPages } from '@/platform/admin';
import { documentationNavigation, legalPages } from '@/platform/publications';
import PlatformRoot, { AccountLayout, HydrateFallback } from '@/platform/root';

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

const organizationSettings = 'orgs/:organization/settings';
const accountPages = [
    { path: 'user/organizations', lazy: page(async () => await import('@/platform/routes/user/organizations')) },
    { path: 'user/settings', lazy: page(async () => await import('@/platform/routes/user/settings')) }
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
                lazy: page(async () => await import('@/platform/layouts/page')),
                children: [
                    { index: true, handle: 'sitemap', lazy: page(async () => await import('@/platform/routes/index')) },
                    {
                        path: 'pricing',
                        handle: 'sitemap',
                        lazy: page(async () => await import('@/platform/routes/pricing'))
                    }
                ]
            },
            {
                id: 'documentation',
                lazy: page(async () => await import('@/platform/layouts/documentation')),
                children: [
                    ...documentationNavigation.map((entry) => ({
                        path: entry.url.slice(1),
                        handle: 'sitemap',
                        id: entry.url.slice(1),
                        lazy: page(async () => await import('@/platform/routes/docs/index'))
                    })),
                    {
                        path: 'docs/*',
                        handle: 'not-found',
                        lazy: page(async () => await import('@/components/layouts/not-found')),
                        id: 'docs-not-found'
                    }
                ]
            },
            {
                lazy: page(async () => await import('@/platform/layouts/legal')),
                children: legalPages.map(({ url, load }) => ({
                    path: url.slice(1),
                    handle: 'sitemap',
                    lazy: page(load)
                }))
            },
            {
                Component: AccountLayout,
                children: [
                    {
                        path: 'login',
                        handle: 'prerender',
                        lazy: page(async () => await import('@/platform/routes/auth/login'))
                    },
                    { path: 'mcp/authorize', lazy: page(async () => await import('@/platform/routes/auth/mcp')) },
                    { path: 'auth/register', lazy: page(async () => await import('@/platform/routes/auth/register')) },
                    {
                        path: 'auth/verify-email',
                        lazy: page(async () => await import('@/platform/routes/auth/verify-email'))
                    },
                    {
                        path: 'auth/forgot-password',
                        lazy: page(async () => await import('@/platform/routes/auth/forgot-password'))
                    },
                    {
                        path: 'auth/reset-password',
                        lazy: page(async () => await import('@/platform/routes/auth/reset-password'))
                    }
                ]
            },
            {
                path: '404',
                handle: 'prerender',
                lazy: page(async () => await import('@/platform/routes/not-found')),
                id: 'not-found'
            },
            {
                id: 'catch-all',
                path: '*',
                handle: 'not-found',
                lazy: page(async () => await import('@/platform/routes/not-found'))
            },
            { path: organizationSettings, Component: EditorRedirect },
            ...accountPages.map(({ path }) => ({ path, Component: EditorRedirect })),
            ...adminPages.map(({ path }) => ({ path: `admin/${path}`, Component: EditorRedirect })),
            {
                lazy: page(async () => await import('@/platform/layouts/editor')),
                children: [
                    { path: 'editor', element: null },
                    {
                        lazy: page(async () => await import('@/platform/layouts/authenticated')),
                        children: [
                            ...accountPages.map((route) => ({ ...route, path: `editor/${route.path}` })),
                            {
                                lazy: page(async () => await import('@/platform/layouts/admin-access')),
                                children: adminPages.map(({ path, load }) => ({
                                    id: `admin-${path}`,
                                    path: `editor/admin/${path}`,
                                    lazy: page(load)
                                }))
                            },
                            {
                                lazy: page(async () => await import('@/platform/layouts/organization-access')),
                                children: [
                                    {
                                        path: `editor/${organizationSettings}`,
                                        lazy: page(async () => await import('@/platform/routes/orgs/settings'))
                                    }
                                ]
                            }
                        ]
                    }
                ]
            }
        ]
    }
] satisfies RouteObject[];

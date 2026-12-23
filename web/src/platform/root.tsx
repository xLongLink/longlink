import { CardLayout, DashboardLoading } from '@xlonglink/core/layouts';
import type { ReactNode } from 'react';
import { Outlet, useLocation } from 'react-router';

import { ApiBoundary, ApiProvider } from '@/components/api';
import { AppearanceProvider } from '@/components/appearance';
import { marketingPath } from '@/lib/appearance';
import { AccountProvider } from '@/platform/account';

import { Reader } from './layouts/reader';
import { documentationNavigation, documentationNavPath, legalPages } from './publications';

export function AccountLayout({ children = <Outlet /> }: { children?: ReactNode }) {
    return (
        <CardLayout>
            <meta name="robots" content="noindex, nofollow" />
            {children}
        </CardLayout>
    );
}

/** Shows the themed loading state while the initial route modules load. */
export function HydrateFallback() {
    const { pathname } = useLocation();
    const path = documentationNavPath(pathname.replace(/\/+$/u, '').toLowerCase());
    const navigation = path === '/docs' || path.startsWith('/docs/') ? documentationNavigation : legalPages;
    if (navigation.some(({ url }) => url === path)) {
        return <Reader navigation={navigation} currentPath={path} />;
    }
    if (/^\/(?:user|admin|orgs)(?:\/|$)/u.test(pathname)) return <CardLayout loading />;
    if (/^\/(?:login|auth)(?:\/|$)/u.test(pathname) || pathname === '/mcp/authorize')
        return (
            <AccountLayout>
                <DashboardLoading />
            </AccountLayout>
        );
    // The document's startup theme styles the fallback before providers mount.
    return <DashboardLoading fullPage />;
}

/** Provides the Platform runtime and native fonts. */
export default function PlatformRoot() {
    const { pathname } = useLocation();
    return marketingPath.test(pathname) ? (
        <AppearanceProvider preference={{ theme: 'dark' }}>
            <Outlet />
        </AppearanceProvider>
    ) : (
        <ApiProvider platformSession>
            <AccountProvider>
                <ApiBoundary fallback={<HydrateFallback />}>
                    <Outlet />
                </ApiBoundary>
            </AccountProvider>
        </ApiProvider>
    );
}

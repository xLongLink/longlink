import { Dashboard } from '@xlonglink/core/layouts';
import { Outlet, useLocation } from 'react-router';

import { ApiBoundary, ApiProvider } from '@/components/api';
import { AppearanceProvider } from '@/components/appearance';
import { PageLoading } from '@/components/ui/utils';
import { marketingPath } from '@/lib/appearance';
import { AccountProvider } from '@/platform/account';
import { PlatformLoading } from '@/platform/layouts/loading';

import { Reader } from './layouts/reader';
import { documentationNavigation, documentationNavPath, legalPages } from './publications';

/** Shows the themed loading state while the initial route modules load. */
export function HydrateFallback() {
    const { pathname } = useLocation();
    const path = documentationNavPath(pathname.replace(/\/+$/u, '').toLowerCase());
    const navigation = path === '/docs' || path.startsWith('/docs/') ? documentationNavigation : legalPages;
    if (navigation.some(({ url }) => url === path)) {
        return <Reader navigation={navigation} currentPath={path} />;
    }
    if (/^\/(?:user|admin|orgs)(?:\/|$)/u.test(pathname)) return <PlatformLoading />;
    if (/^\/(?:login|auth)(?:\/|$)/u.test(pathname) || pathname === '/mcp/authorize')
        return (
            <Dashboard>
                <PageLoading label="Loading" />
            </Dashboard>
        );
    // The document's startup theme styles the fallback before providers mount.
    return <PageLoading fullscreen label="Loading" />;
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

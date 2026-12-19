import { marketingPath } from '@/lib/appearance';
import Content from '@/components/layouts/content';
import { Outlet, useLocation } from 'react-router';
import { PageLoading } from '@/components/ui/utils';
import { AccountProvider } from '@/platform/account';
import { ApiBoundary, ApiProvider } from '@/components/api';
import { AppearanceProvider } from '@/components/appearance';
import { PlatformLoading } from '@/platform/layouts/loading';

/** Shows the themed loading state while the initial route modules load. */
export function HydrateFallback() {
    const { pathname } = useLocation();
    if (/^\/(user|admin|orgs)(\/|$)/.test(pathname)) return <PlatformLoading />;
    if (/^\/(login|auth)(\/|$)/.test(pathname) || pathname === '/mcp/authorize')
        return (
            <Content>
                <PageLoading label="Loading" />
            </Content>
        );
    // The document's startup theme styles the fallback before providers mount.
    return <PageLoading label="Loading" />;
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

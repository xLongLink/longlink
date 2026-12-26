import { Logo, Wordmark } from '@xlonglink/core/brand';
import { useSidebar } from '@xlonglink/core/hooks';
import { type SidebarLink, SidebarMenuButton, SidebarNavigation } from '@xlonglink/core/ui';
import { Link as RouterLink, useLocation } from 'react-router';

/** Finds the longest platform tab path that matches a pathname. */
function findActiveTab(tabs: readonly SidebarLink[], pathname: string) {
    const normalizedPathname = pathname.replace(/\/+$/u, '') || '/';
    let bestTab: SidebarLink | undefined;
    let bestMatchLength = 0;

    // Rank normalized paths while retaining the original tab identity.
    for (const tab of tabs) {
        const tabPathname = tab.href.replace(/\/+$/u, '') || '/';

        const matches = tabPathname === normalizedPathname || normalizedPathname.startsWith(`${tabPathname}/`);
        if (matches && tabPathname.length > bestMatchLength) {
            bestTab = tab;
            bestMatchLength = tabPathname.length;
        }
    }

    return bestTab?.href;
}

export function Home({ href = '/' }: { href?: string }) {
    const { state, isMobile } = useSidebar();
    return (
        <SidebarMenuButton size="lg" render={<RouterLink to={href} aria-label="LongLink home" />}>
            {!isMobile && state === 'collapsed' ? <Logo aria-hidden /> : <Wordmark aria-hidden width="100%" />}
        </SidebarMenuButton>
    );
}

export function Navigation({ tabs, activeTab }: { tabs: readonly SidebarLink[]; activeTab?: string }) {
    const { pathname } = useLocation();
    return <SidebarNavigation items={tabs} activeHref={activeTab ?? findActiveTab(tabs, pathname)} />;
}

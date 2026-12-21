import { useSidebar } from '@xlonglink/core/hooks';
import { Dashboard } from '@xlonglink/core/layouts';
import type { ReactElement, ReactNode } from 'react';
import { Logo, Wordmark } from '@xlonglink/core/brand';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { Link as RouterLink, useLocation } from 'react-router';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@xlonglink/core/ui';

interface NavigationTab {
    href: string;
    icon?: ReactElement;
    label: string;
    handlePrefetch?: () => void;
}

interface PlatformProps {
    action: ReactNode;
    activeTab?: string;
    breadcrumb?: ReactNode;
    children: ReactNode;
    homeHref?: string;
    navigationFallback?: ReactNode;
    sidebarHeader?: ReactNode;
    tabs?: readonly NavigationTab[];
    toolbarAction?: ReactNode;
}

/** Finds the longest platform tab path that matches a pathname. */
function findActiveTab(tabs: readonly NavigationTab[], pathname: string): NavigationTab | undefined {
    const normalizedPathname = pathname.replace(/\/+$/u, '') || '/';
    let bestTab: NavigationTab | null = null;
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

    return bestTab ?? undefined;
}

function Home({ href }: { href: string }) {
    const { state, isMobile } = useSidebar();
    return (
        <SidebarMenuButton size="lg" render={<RouterLink to={href} aria-label="LongLink home" />}>
            {!isMobile && state === 'collapsed' ? (
                <Logo aria-hidden className="size-8!" />
            ) : (
                <Wordmark aria-hidden className="h-auto! w-full!" />
            )}
        </SidebarMenuButton>
    );
}

function Navigation({
    tabs,
    selected,
    fallback
}: {
    tabs: readonly NavigationTab[];
    selected?: NavigationTab;
    fallback?: ReactNode;
}) {
    const { setOpenMobile } = useSidebar();
    return (
        <SidebarMenu>
            {tabs.length === 0 && fallback}
            {tabs.map((tab) => (
                <SidebarMenuItem key={tab.href}>
                    <SidebarMenuButton
                        isActive={selected === tab}
                        tooltip={tab.label}
                        aria-label={tab.label}
                        aria-current={selected === tab ? 'page' : undefined}
                        onFocus={tab.handlePrefetch}
                        onPointerEnter={tab.handlePrefetch}
                        onClick={(event) => {
                            if (
                                event.defaultPrevented ||
                                event.button !== 0 ||
                                event.metaKey ||
                                event.ctrlKey ||
                                event.shiftKey ||
                                event.altKey
                            )
                                return;
                            setOpenMobile(false);
                        }}
                        render={<RouterLink to={tab.href} />}
                    >
                        {tab.icon}
                        <span>{tab.label}</span>
                    </SidebarMenuButton>
                </SidebarMenuItem>
            ))}
        </SidebarMenu>
    );
}

const emptyTabs: readonly NavigationTab[] = [];

export default function Platform({
    action,
    activeTab,
    breadcrumb,
    children,
    homeHref = '/',
    navigationFallback,
    sidebarHeader,
    tabs = emptyTabs,
    toolbarAction
}: PlatformProps) {
    const { pathname } = useLocation();
    const selected =
        activeTab === undefined ? findActiveTab(tabs, pathname) : tabs.find((tab) => tab.href === activeTab);

    return (
        <Dashboard
            sidebarHeader={sidebarHeader ?? <Home href={homeHref} />}
            navigation={<Navigation tabs={tabs} selected={selected} fallback={navigationFallback} />}
            sidebarFooter={action}
            breadcrumb={breadcrumb ?? <Breadcrumbs items={[{ label: selected?.label }]} />}
            actions={toolbarAction}
        >
            {children}
        </Dashboard>
    );
}

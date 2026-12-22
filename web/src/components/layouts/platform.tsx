import { Logo, Wordmark } from '@xlonglink/core/brand';
import { useSidebar } from '@xlonglink/core/hooks';
import { Dashboard } from '@xlonglink/core/layouts';
import { Breadcrumbs, SidebarMenu, SidebarMenuButton, SidebarMenuItem, Stack } from '@xlonglink/core/ui';
import type { ReactElement, ReactNode } from 'react';
import { Link as RouterLink, useLocation } from 'react-router';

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
    container?: 'standard' | 'wide';
    gap?: number;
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
            {!isMobile && state === 'collapsed' ? <Logo aria-hidden /> : <Wordmark aria-hidden width="100%" />}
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

export default function Platform({
    action,
    activeTab,
    breadcrumb,
    children,
    container,
    gap = 0,
    homeHref = '/',
    navigationFallback,
    sidebarHeader,
    tabs = [],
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
            {container ? (
                <Stack fill container={container === 'wide' ? 'full' : 1056} gap={gap} padding={2}>
                    {children}
                </Stack>
            ) : (
                children
            )}
        </Dashboard>
    );
}

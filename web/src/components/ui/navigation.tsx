import { Logo, Wordmark } from '@xlonglink/core/brand';
import { useSidebar } from '@xlonglink/core/hooks';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@xlonglink/core/ui';
import { createContext, type ReactElement, type RefObject, useContext, useLayoutEffect } from 'react';
import { Link as RouterLink, useLocation } from 'react-router';

interface NavigationTab {
    href: string;
    icon?: ReactElement;
    label: string;
    handlePrefetch?: () => void;
}

export const SidebarPreference = createContext<RefObject<boolean> | null>(null);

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

export function Home({ href = '/' }: { href?: string }) {
    const { state, isMobile } = useSidebar();
    return (
        <SidebarMenuButton size="lg" render={<RouterLink to={href} aria-label="LongLink home" />}>
            {!isMobile && state === 'collapsed' ? <Logo aria-hidden /> : <Wordmark aria-hidden width="100%" />}
        </SidebarMenuButton>
    );
}

export function Navigation({ tabs, activeTab }: { tabs: readonly NavigationTab[]; activeTab?: string }) {
    const { pathname } = useLocation();
    const selected =
        activeTab === undefined ? findActiveTab(tabs, pathname) : tabs.find((tab) => tab.href === activeTab);
    const { open, setOpen, setOpenMobile } = useSidebar();
    const preference = useContext(SidebarPreference);

    useLayoutEffect(() => {
        if (preference) setOpen(preference.current);
    }, [preference, setOpen]);

    useLayoutEffect(() => {
        return () => {
            if (preference) preference.current = open;
        };
    }, [preference, open]);
    return (
        <SidebarMenu>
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

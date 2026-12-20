import { useLocation } from 'react-router';
import { AppLoading, ViewLoading } from '@/components/layouts/loading';
import { Skeleton, SidebarMenuButton, SidebarMenuItem } from '@xlonglink/core/ui';

export function OrganizationHeaderLoading() {
    return (
        <SidebarMenuButton size="lg" render={<div role="status" aria-label="Loading organization" />}>
            <span aria-hidden="true" className="block size-8 shrink-0 rounded-lg">
                <Skeleton shape="block" />
            </span>
            <span aria-hidden="true" className="flex min-w-0 flex-1 flex-col group-data-[collapsible=icon]:hidden">
                <span className="flex h-4 items-center">
                    <span className="block h-4 w-24 max-w-full">
                        <Skeleton shape="block" />
                    </span>
                </span>
                <span className="flex h-4 items-center">
                    <span className="block h-3 w-20 max-w-full">
                        <Skeleton shape="block" />
                    </span>
                </span>
            </span>
        </SidebarMenuButton>
    );
}

export function OrganizationNavigationLoading() {
    return (
        <>
            {['first', 'second'].map((item) => (
                <SidebarMenuItem key={item} aria-hidden="true">
                    <SidebarMenuButton render={<div />}>
                        <span className="block h-4 w-26 max-w-full shrink-0 group-data-[collapsible=icon]:w-4">
                            <Skeleton shape="block" />
                        </span>
                    </SidebarMenuButton>
                </SidebarMenuItem>
            ))}
        </>
    );
}

export function PlatformLoading({ label = 'Loading page' }: { label?: string }) {
    const { pathname } = useLocation();
    const organization = /^\/orgs\/[^/]+(\/|$)/.test(pathname);

    return (
        <AppLoading
            sidebarHeader={organization ? <OrganizationHeaderLoading /> : undefined}
            navigationFallback={organization ? <OrganizationNavigationLoading /> : undefined}
        >
            <OrganizationLoading label={label} />
        </AppLoading>
    );
}

export function OrganizationLoading({ label = 'Loading organization' }: { label?: string }) {
    const { pathname } = useLocation();
    const settings = /^\/orgs\/[^/]+\/settings\/?$/.test(pathname);
    const landing = /^\/orgs\/[^/]+\/?$/.test(pathname);

    if (!settings && !landing) return <ViewLoading label={label} />;

    return (
        <div role="status" aria-label={label} className="flex min-w-0 flex-col gap-9">
            <span className="block h-8 w-40">
                <Skeleton shape="block" />
            </span>
            {settings ? (
                <div aria-hidden="true" className="flex max-w-xl flex-col gap-6">
                    {['name', 'description', 'actions'].map((field) => (
                        <div key={field} className="flex flex-col gap-2">
                            <span className="block h-4 w-24">
                                <Skeleton shape="block" />
                            </span>
                            <span className="block h-9 w-full">
                                <Skeleton shape="block" />
                            </span>
                        </div>
                    ))}
                </div>
            ) : (
                <div aria-hidden="true" className="flex flex-wrap gap-x-10.5 gap-y-7">
                    {['first', 'second', 'third', 'fourth'].map((item) => (
                        <div key={item} className="flex w-24 flex-col items-center gap-2">
                            <span className="block size-24 rounded-xl">
                                <Skeleton shape="block" />
                            </span>
                            <span className="block h-6 w-20">
                                <Skeleton shape="block" />
                            </span>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

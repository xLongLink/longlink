import { useLocation } from 'react-router';
import { Skeleton } from '@/components/shadcn/skeleton';
import { AppLoading, ViewLoading } from '@/components/layouts/loading';
import { SidebarMenuButton, SidebarMenuItem } from '@/components/shadcn/sidebar';

export function OrganizationHeaderLoading() {
    return (
        <SidebarMenuButton size="lg" render={<div role="status" aria-label="Loading organization" />}>
            <Skeleton aria-hidden="true" className="size-8 shrink-0 rounded-lg motion-reduce:animate-none" />
            <span aria-hidden="true" className="flex min-w-0 flex-1 flex-col group-data-[collapsible=icon]:hidden">
                <span className="flex h-4 items-center">
                    <Skeleton className="h-4 w-24 max-w-full motion-reduce:animate-none" />
                </span>
                <span className="flex h-4 items-center">
                    <Skeleton className="h-3 w-20 max-w-full motion-reduce:animate-none" />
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
                    <SidebarMenuButton className="h-7 rounded-lg" render={<div />}>
                        <Skeleton className="h-4 w-26 max-w-full shrink-0 group-data-[collapsible=icon]:w-4 motion-reduce:animate-none" />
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
            <Skeleton className="h-8 w-40 motion-reduce:animate-none" />
            {settings ? (
                <div aria-hidden="true" className="flex max-w-xl flex-col gap-6">
                    {['name', 'description', 'actions'].map((field) => (
                        <div key={field} className="flex flex-col gap-2">
                            <Skeleton className="h-4 w-24 motion-reduce:animate-none" />
                            <Skeleton className="h-9 w-full motion-reduce:animate-none" />
                        </div>
                    ))}
                </div>
            ) : (
                <div aria-hidden="true" className="flex flex-wrap gap-x-10.5 gap-y-7">
                    {['first', 'second', 'third', 'fourth'].map((item) => (
                        <div key={item} className="flex w-24 flex-col items-center gap-2">
                            <Skeleton className="size-24 rounded-xl motion-reduce:animate-none" />
                            <Skeleton className="h-6 w-20 motion-reduce:animate-none" />
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

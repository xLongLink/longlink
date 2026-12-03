import type { ReactNode } from 'react';
import Platform from '@/components/layouts/platform';
import { Skeleton } from '@/components/shadcn/skeleton';
import { SidebarMenuButton } from '@/components/shadcn/sidebar';
import { PageContainer } from '@/components/layouts/page-container';

export function ViewLoading({ label = 'Loading page' }: { label?: string }) {
    return (
        <div role="status" aria-label={label} className="flex min-w-0 flex-col gap-8 p-4">
            <div aria-hidden="true" className="flex flex-col gap-6">
                <Skeleton className="h-8 w-40 motion-reduce:animate-none" />
                <Skeleton className="h-9 w-full max-w-sm motion-reduce:animate-none" />
                <div className="flex flex-col gap-4">
                    {['first', 'second', 'third'].map((row) => (
                        <Skeleton key={row} className="h-10 w-full motion-reduce:animate-none" />
                    ))}
                </div>
            </div>
        </div>
    );
}

export function AppLoading({
    label = 'Loading page',
    children,
    sidebarHeader,
    navigationFallback
}: {
    label?: string;
    children?: ReactNode;
    sidebarHeader?: ReactNode;
    navigationFallback?: ReactNode;
}) {
    return (
        <Platform
            sidebarHeader={sidebarHeader}
            action={
                <SidebarMenuButton size="lg" render={<div aria-hidden="true" />}>
                    <Skeleton className="size-8 shrink-0 rounded-full motion-reduce:animate-none" />
                    <span className="flex min-w-0 flex-1 flex-col gap-1 group-data-[collapsible=icon]:hidden">
                        <Skeleton className="h-4 w-24 max-w-full motion-reduce:animate-none" />
                        <Skeleton className="h-3 w-32 max-w-full motion-reduce:animate-none" />
                    </span>
                </SidebarMenuButton>
            }
            breadcrumb={<Skeleton aria-hidden="true" className="h-4 w-32 motion-reduce:animate-none" />}
            navigationFallback={
                navigationFallback ?? (
                    <li aria-hidden="true" className="flex flex-col gap-3 p-2">
                        {['first', 'second', 'third'].map((item) => (
                            <Skeleton key={item} className="h-5 w-full motion-reduce:animate-none" />
                        ))}
                    </li>
                )
            }
        >
            <PageContainer>{children ?? <ViewLoading label={label} />}</PageContainer>
        </Platform>
    );
}

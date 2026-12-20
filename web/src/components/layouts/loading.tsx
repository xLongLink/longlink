import type { ReactNode } from 'react';
import Platform from '@/components/layouts/platform';
import { Skeleton, SidebarMenuButton } from '@xlonglink/core/ui';
import { PageContainer } from '@/components/layouts/page-container';

export function ViewLoading({ label = 'Loading page' }: { label?: string }) {
    return (
        <div role="status" aria-label={label} className="flex min-w-0 flex-col gap-8 p-4">
            <div aria-hidden="true" className="flex flex-col gap-6">
                <span className="block h-8 w-40">
                    <Skeleton shape="block" />
                </span>
                <span className="block h-9 w-full max-w-sm">
                    <Skeleton shape="block" />
                </span>
                <div className="flex flex-col gap-4">
                    {['first', 'second', 'third'].map((row) => (
                        <span key={row} className="block h-10 w-full">
                            <Skeleton shape="block" />
                        </span>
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
                    <Skeleton shape="avatar" />
                    <span className="flex min-w-0 flex-1 flex-col gap-1 group-data-[collapsible=icon]:hidden">
                        <span className="block h-4 w-24 max-w-full">
                            <Skeleton shape="block" />
                        </span>
                        <span className="block h-3 w-32 max-w-full">
                            <Skeleton shape="block" />
                        </span>
                    </span>
                </SidebarMenuButton>
            }
            breadcrumb={
                <span aria-hidden="true" className="block h-4 w-32">
                    <Skeleton shape="block" />
                </span>
            }
            navigationFallback={
                navigationFallback ?? (
                    <li aria-hidden="true" className="flex flex-col gap-3 p-2">
                        {['first', 'second', 'third'].map((item) => (
                            <span key={item} className="block h-5 w-full">
                                <Skeleton shape="block" />
                            </span>
                        ))}
                    </li>
                )
            }
        >
            <PageContainer>{children ?? <ViewLoading label={label} />}</PageContainer>
        </Platform>
    );
}

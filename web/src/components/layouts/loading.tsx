import type { ReactNode } from 'react';
import Platform from '@/components/layouts/platform';
import { PageContainer } from '@/components/layouts/page-container';
import { Box, Stack, Skeleton, SidebarMenuButton } from '@xlonglink/core/ui';

export function ViewLoading({ label = 'Loading page' }: { label?: string }) {
    return (
        <Stack role="status" aria-label={label} padding={4} gap={6}>
            <Box height="2rem" width="10rem" maxWidth="100%">
                <Skeleton shape="block" />
            </Box>
            <Box height="2.25rem" maxWidth="24rem">
                <Skeleton shape="block" />
            </Box>
            <Stack gap={4}>
                {['first', 'second', 'third'].map((row) => (
                    <Box key={row} height="2.5rem">
                        <Skeleton shape="block" />
                    </Box>
                ))}
            </Stack>
        </Stack>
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

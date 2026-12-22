import { useSidebar } from '@xlonglink/core/hooks';
import { Box, SidebarMenuButton, SidebarMenuItem, SidebarMenuSkeleton, Skeleton, Stack } from '@xlonglink/core/ui';
import type { ReactNode } from 'react';

import { PageContainer } from '@/components/layouts/page-container';
import Platform from '@/components/layouts/platform';

export function SidebarIdentityLoading({ organization = false }: { organization?: boolean }) {
    const { isMobile, state } = useSidebar();

    return (
        <SidebarMenuButton
            size="lg"
            render={organization ? <div role="status" aria-label="Loading organization" /> : <div aria-hidden="true" />}
        >
            {organization ? (
                <Box width="2rem" height="2rem">
                    <Skeleton shape="block" />
                </Box>
            ) : (
                <Skeleton shape="avatar" />
            )}
            {(isMobile || state === 'expanded') && (
                <Box width={organization ? '6rem' : '8rem'}>
                    <Stack gap={1}>
                        <Box maxWidth="6rem">
                            <Skeleton />
                        </Box>
                        <Box height="0.75rem" maxWidth={organization ? '5rem' : undefined}>
                            <Skeleton shape="block" />
                        </Box>
                    </Stack>
                </Box>
            )}
        </SidebarMenuButton>
    );
}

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
            action={<SidebarIdentityLoading />}
            breadcrumb={
                <Box height="1rem" width="8rem" aria-hidden="true">
                    <Skeleton shape="block" />
                </Box>
            }
            navigationFallback={
                navigationFallback ??
                ['first', 'second', 'third'].map((item) => (
                    <SidebarMenuItem key={item} aria-hidden="true">
                        <SidebarMenuSkeleton />
                    </SidebarMenuItem>
                ))
            }
        >
            <PageContainer>{children ?? <ViewLoading label={label} />}</PageContainer>
        </Platform>
    );
}

import { Box, SidebarMenuItem, SidebarMenuSkeleton, Skeleton, Stack, Tile } from '@xlonglink/core/ui';
import { useLocation } from 'react-router';

import { AppLoading, SidebarIdentityLoading, ViewLoading } from '@/components/layouts/loading';

export function OrganizationHeaderLoading() {
    return <SidebarIdentityLoading organization />;
}

export function OrganizationNavigationLoading() {
    return (
        <>
            {['first', 'second'].map((item) => (
                <SidebarMenuItem key={item} aria-hidden="true">
                    <SidebarMenuSkeleton />
                </SidebarMenuItem>
            ))}
        </>
    );
}

export function PlatformLoading({ label = 'Loading page' }: { label?: string }) {
    const { pathname } = useLocation();
    const organization = /^\/orgs\/[^/]+(?:\/|$)/u.test(pathname);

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
    const settings = /^\/orgs\/[^/]+\/settings\/?$/u.test(pathname);
    const landing = /^\/orgs\/[^/]+\/?$/u.test(pathname);

    if (!settings && !landing) return <ViewLoading label={label} />;

    return (
        <Stack gap={9} role="status" aria-label={label}>
            <Box height={landing ? '2.25rem' : '2rem'} width="10rem">
                <Skeleton shape="block" />
            </Box>
            {settings ? (
                <Box aria-hidden="true" maxWidth="36rem">
                    <Stack gap={6}>
                        {['name', 'description', 'actions'].map((field) => (
                            <Stack gap={2} key={field}>
                                <Box width="6rem">
                                    <Skeleton />
                                </Box>
                                <Box height="2.25rem">
                                    <Skeleton shape="block" />
                                </Box>
                            </Stack>
                        ))}
                    </Stack>
                </Box>
            ) : (
                <Stack
                    as="ul"
                    aria-label="Solutions"
                    aria-hidden
                    direction="horizontal"
                    wrap="wrap"
                    align="start"
                    gap={7}
                >
                    {['first', 'second', 'third', 'fourth'].map((key) => (
                        <li key={key}>
                            <Tile loading />
                        </li>
                    ))}
                </Stack>
            )}
        </Stack>
    );
}

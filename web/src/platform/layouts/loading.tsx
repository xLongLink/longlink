import { useLocation } from 'react-router';
import { AppLoading, SidebarIdentityLoading, ViewLoading } from '@/components/layouts/loading';
import { Stack, Box, Skeleton, SidebarMenuSkeleton, SidebarMenuItem } from '@xlonglink/core/ui';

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
            <Box height="2rem" width="10rem">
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
                <div aria-hidden="true" className="flex flex-wrap gap-x-10.5 gap-y-7">
                    {['first', 'second', 'third', 'fourth'].map((item) => (
                        <Stack key={item} align="center" gap={2}>
                            <Box width="6rem" height="6rem">
                                <Skeleton shape="block" />
                            </Box>
                            <Box height="1.5rem" width="5rem">
                                <Skeleton shape="block" />
                            </Box>
                        </Stack>
                    ))}
                </div>
            )}
        </Stack>
    );
}
